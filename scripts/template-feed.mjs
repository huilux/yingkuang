import {createHash,createPrivateKey,createPublicKey,generateKeyPairSync,sign,verify} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,existsSync,readdirSync,cpSync,statSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {parseOfficialCatalog,parseTemplateIndex,unpackOfficialTemplates,prepareOfficialCatalog} from '../src/official-templates.ts';
import {isValidTemplate,parseBuiltInCatalog} from '../src/builtin-template-catalog.ts';
import {parseTemplateBackup,sanitizeTemplateForShare,serializeTemplateBackup} from '../src/template-library.ts';
import {effectiveTemplateCategory} from '../src/template-organization.ts';
import config from '../src/data/template-update.json' with {type:'json'};
import fonts from '../src/font-catalog.json' with {type:'json'};

const root=fileURLToPath(new URL('../',import.meta.url));
const {values,positionals}=parseArgs({
  allowPositionals:true,
  options:{
    source:{type:'string'},
    version:{type:'string'},
    revision:{type:'string'},
    notes:{type:'string'},
    key:{type:'string'},
    output:{type:'string'},
    feed:{type:'string'},
    'min-app-version':{type:'string'},
    'split-by-category':{type:'boolean'},
  },
});
const feed=resolve(root,values.feed??'template-feed');
const read=path=>readFileSync(path,'utf8');
const hash=source=>createHash('sha256').update(source).digest('hex');
const publicKey=createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),Buffer.from(config.publicKey,'base64')]),format:'der',type:'spki'});
function signingKey() {
  const source=values.key?read(resolve(values.key)):process.env.TEMPLATE_SIGNING_PRIVATE_KEY;
  if(!source) throw new Error('Set TEMPLATE_SIGNING_PRIVATE_KEY or pass --key with the private signing key path');
  const key=createPrivateKey(source);
  if(!createPublicKey(key).export({format:'der',type:'spki'}).equals(publicKey.export({format:'der',type:'spki'}))) throw new Error('Signing key does not match the application public key');
  return key;
}
function envelope(index,signature,catalog) {return JSON.stringify({format:'yingkuang-official-template-package',version:1,index,signature,catalog},null,2)+'\n';}
// A signed index must not invite an older renderer to install unsupported layouts.
function checkRendererVersion(templates, version) {
  const modern = templates.some(t => Object.values(t.layouts).some(doc =>
    doc.frame.photoBorderWidth !== undefined ||
    doc.alignments?.some(rule => rule.fitOnlyGap !== undefined) ||
    doc.layers.some(layer => layer.shapeOptions || layer.paletteOptions || layer.markOptions ||
      layer.letterSpacing !== undefined || layer.lineHeight !== undefined || layer.textAlign !== undefined ||
      layer.textOptions?.maxHeight !== undefined ||
      (layer.textOptions?.variables && /\{\s*(?:camera|make)\s*\|\s*brand\s*\}/.test(layer.customValue)) ||
      layer.fontFamily.split(',').some(name => ['Outfit','Antonio','Instrument Serif','Inter','JetBrains Mono','Noto Sans SC','Noto Serif SC','Roboto Condensed','Caveat'].includes(name.trim())))));
  if (!modern) return;
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([\w.-]+))?$/.exec(version);
  if (!match) throw new Error('Invalid --min-app-version');
  const [,major,minor,patch,pre] = match;
  if (+major > 0 || +minor > 6 || (+minor === 6 && +patch > 0)) return;
  if (+minor === 6 && +patch === 0) {
    const [channel, number] = pre?.split('.') ?? [];
    if (!pre || channel > 'beta' || (channel === 'beta' && number && (!/^\d+$/.test(number) || +number >= 3))) return;
  }
  throw new Error('These layouts require --min-app-version 0.6.0-beta.3 or later');
}
function validate(directory) {
  const index=read(resolve(directory,'index.json'));
  const signature=read(resolve(directory,'index.sig')).trim();
  const manifest=parseTemplateIndex(index);
  if(!verify(null,Buffer.from(index),publicKey,Buffer.from(signature,'base64'))) throw new Error('Invalid template index signature');
  const source=read(resolve(directory,manifest.path));
  const catalog=parseOfficialCatalog(source);
  if(hash(source)!==manifest.sha256 || Buffer.byteLength(source)!==manifest.bytes || catalog.templates.length!==manifest.templateCount) throw new Error('Template payload does not match signed index');
  for(const version of readdirSync(resolve(directory,'releases'))) {
    const release=resolve(directory,'releases',version);
    if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(version)) throw new Error('Invalid release directory');
    const pack=JSON.parse(read(resolve(release,'official-templates.json')));
    if(!verify(null,Buffer.from(pack.index),publicKey,Buffer.from(pack.signature,'base64'))) throw new Error(`Invalid release signature ${version}`);
    const {index: metadata}=unpackOfficialTemplates(pack,manifest.revision);
    if(pack.format!=='yingkuang-official-template-package' || pack.version!==1 || metadata.version!==version || hash(pack.catalog)!==metadata.sha256 || pack.catalog!==read(resolve(release,'templates.json'))) throw new Error(`Invalid historical release ${version}`);

  }
  return {index,signature,source,manifest};
}

if(positionals[0]==='prepare') {
  if(!values['min-app-version']) throw new Error('Provide --min-app-version explicitly for the rendering features used by these templates');
  const version=values.version,revision=Number(values.revision);
  if(!version || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(version) || !Number.isSafeInteger(revision) || revision<1) throw new Error('Provide --version and increasing integer --revision');
  const directory=resolve(feed,'releases',version);
  if(existsSync(directory)) throw new Error('Published template versions are immutable; choose a new version');
  if(existsSync(resolve(feed,'index.json')) && revision<=JSON.parse(read(resolve(feed,'index.json'))).revision) throw new Error('Revision must increase');
  const input=read(resolve(root,values.source??'templates/official.json'));
  const backup=JSON.parse(input).format==='yingkuang-template-backup'?parseTemplateBackup(input):parseOfficialCatalog(input);
  const prepared=prepareOfficialCatalog(backup.templates,backup.defaultTemplateId,version,revision);
  const templates=prepared.templates;
  checkRendererVersion(templates, values['min-app-version']);
  const source=JSON.stringify(prepared,null,2)+'\n';
  parseOfficialCatalog(source);
  const used=new Set(templates.flatMap(t=>Object.values(t.layouts).flatMap(doc=>doc.layers.flatMap(l=>l.fontFamily.split(',').map(name=>name.trim())))));
  const index=JSON.stringify({format:'yingkuang-template-feed',schemaVersion:1,revision,version,minAppVersion:values['min-app-version'],path:`releases/${version}/templates.json`,sha256:hash(source),bytes:Buffer.byteLength(source),templateCount:templates.length,notes:values.notes??'',fonts:fonts.filter(font=>used.has(font.family)).map(font=>font.family)},null,2)+'\n';
  parseTemplateIndex(index);
  const signature=sign(null,Buffer.from(index),signingKey()).toString('base64');
  mkdirSync(directory,{recursive:true});
  writeFileSync(resolve(directory,'templates.json'),source);
  writeFileSync(resolve(directory,'official-templates.json'),envelope(index,signature,source));
  writeFileSync(resolve(feed,'index.json'),index);
  writeFileSync(resolve(feed,'index.sig'),signature+'\n');
  validate(feed);
  console.log(`Prepared ${version}: ${templates.length} templates, ${Buffer.byteLength(source)} bytes`);
} else if(positionals[0]==='check') {
  const {manifest}=validate(feed);console.log(`Verified signed template feed ${manifest.version}`);
} else if(positionals[0]==='sync-bundled') {
  validate(feed);
  const version=values.version??JSON.parse(read(resolve(feed,'index.json'))).version;
  if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(version))throw new Error('Invalid bundled version');
  const source=read(resolve(feed,'releases',version,'official-templates.json'));
  const pack=JSON.parse(source);
  const {index}=unpackOfficialTemplates(pack);
  writeFileSync(resolve(root,'src/data/builtin-templates.json'),pack.catalog);
  writeFileSync(resolve(root,'src/data/bundled-template-package.json'),source);
  writeFileSync(resolve(root,'src/data/template-update.json'),JSON.stringify({...config,bundledVersion:index.version,bundledRevision:index.revision},null,2)+'\n');
  console.log(`Bundled offline templates now match ${index.version}`);
} else if(positionals[0]==='build') {
  const {index,source,manifest}=validate(feed);
  if(!values.output) throw new Error('Provide --output');
  const output=resolve(root,values.output);
  if(output===feed || output===root || feed.startsWith(output+'/')) throw new Error('Output must be a separate deployment directory');
  mkdirSync(dirname(output),{recursive:true});cpSync(feed,output,{recursive:true});
  const signature=sign(null,Buffer.from(index),signingKey()).toString('base64');
  writeFileSync(resolve(output,'index.sig'),signature+'\n');
  writeFileSync(resolve(output,'releases',manifest.version,'official-templates.json'),envelope(index,signature,source));
  writeFileSync(resolve(output,'.nojekyll'),'');
  writeFileSync(resolve(output,'index.html'),'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>映框官方模板</title><h1>映框官方模板</h1><p>需要映框 '+manifest.minAppVersion+' 或更新版本。</p><p>请在映框的模板库中检查更新，或下载官方模板包后离线导入。</p><p><a href="'+manifest.path.replace('templates.json','official-templates.json')+'">下载官方模板包 '+manifest.version+'</a></p><p><a href="https://github.com/huilux/yingkuang">项目仓库</a></p></html>');
  validate(output);console.log(`Built template site ${manifest.version}`);
} else if(positionals[0]==='keygen') {
  if(!values.output) throw new Error('Provide --output directory for the new Ed25519 key pair');
  const outDir=resolve(root,values.output);
  mkdirSync(outDir,{recursive:true});
  const {privateKey,publicKey:pub}=generateKeyPairSync('ed25519');
  const pem=privateKey.export({format:'pem',type:'pkcs8'}).toString();
  const der=pub.export({format:'der',type:'spki'});
  const rawBase64=der.subarray(der.length-32).toString('base64');
  writeFileSync(resolve(outDir,'private.pem'),pem,{mode:0o600});
  writeFileSync(resolve(outDir,'public-key.txt'),rawBase64+'\n');
  console.log(`Generated Ed25519 key pair in ${outDir}\nPublic key (Base64): ${rawBase64}\nKeep private.pem secret and never commit it to Git.`);
} else if(positionals[0]==='publish-custom') {
  if(!values.source || !values.output) throw new Error('Provide --source <file-or-dir> and --output <dir>');
  const version=values.version ?? new Date().toISOString().slice(0,10).replace(/-/g,'.');
  const revision=Number(values.revision ?? '1');
  const minAppVersion=values['min-app-version'] ?? '0.6.0-beta.3';
  if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(version) || !Number.isSafeInteger(revision) || revision<1) {
    throw new Error('Provide valid --version and positive integer --revision');
  }
  const sourcePath=resolve(root,values.source);
  const outDir=resolve(root,values.output);
  const files=statSync(sourcePath).isDirectory()
    ? readdirSync(sourcePath).filter(name=>!name.startsWith('.') && name.toLowerCase().endsWith('.json')).sort().map(name=>resolve(sourcePath,name))
    : [sourcePath];
  const collected=[];
  const seen=new Set();
  for(const file of files) {
    const parsed=JSON.parse(read(file));
    let list;
    if(parsed.format==='yingkuang-template-backup') {
      list=parseTemplateBackup(JSON.stringify(parsed)).templates;
    } else if(parsed.format==='yingkuang-builtin-templates') {
      list=parseBuiltInCatalog(parsed).templates;
    } else if(Array.isArray(parsed.templates)) {
      list=parsed.templates;
      const bad=list.findIndex(item=>!isValidTemplate(item));
      if(bad>=0) throw new Error(`Invalid template #${bad+1} in ${file}`);
    } else {
      throw new Error(`Unsupported template JSON format in ${file}`);
    }
    for(const item of list) {
      const clean=sanitizeTemplateForShare(item);
      if(!seen.has(clean.id)) {
        seen.add(clean.id);
        collected.push(clean);
      }
    }
  }
  if(!collected.length) throw new Error('No valid templates found in --source');
  if(collected.length>500) throw new Error('Custom feed supports at most 500 templates');
  checkRendererVersion(collected,minAppVersion);

  const MAX_FEED_BYTES=8*1024*1024;
  const releaseDir=resolve(outDir,'releases',version);
  mkdirSync(releaseDir,{recursive:true});

  let manifestObj;
  if(values['split-by-category']) {
    const groups=new Map();
    for(const tpl of collected) {
      const cat=effectiveTemplateCategory(tpl);
      if(!groups.has(cat)) groups.set(cat,[]);
      groups.get(cat).push(tpl);
    }
    const packsDir=resolve(releaseDir,'packs');
    mkdirSync(packsDir,{recursive:true});
    const packs=[];
    let totalBytes=0;
    for(const [cat,list] of [...groups.entries()].sort((a,b)=>a[0].localeCompare(b[0]))) {
      const payload=serializeTemplateBackup(list,list[0].id)+'\n';
      const bytes=Buffer.byteLength(payload);
      totalBytes+=bytes;
      if(totalBytes>MAX_FEED_BYTES) throw new Error('Total custom feed payload exceeds 8 MB limit');
      const relPath=`releases/${version}/packs/${cat}.json`;
      writeFileSync(resolve(outDir,relPath),payload);
      packs.push({
        id:cat,
        path:relPath,
        sha256:hash(payload),
        bytes,
        templateCount:list.length,
      });
    }
    manifestObj={
      format:'yingkuang-template-feed',
      schemaVersion:2,
      revision,
      version,
      minAppVersion,
      templateCount:collected.length,
      notes:values.notes ?? '',
      packs,
    };
  } else {
    const payload=serializeTemplateBackup(collected,collected[0].id)+'\n';
    const bytes=Buffer.byteLength(payload);
    if(bytes>MAX_FEED_BYTES) throw new Error('Custom feed payload exceeds 8 MB limit');
    const relPath=`releases/${version}/templates.json`;
    writeFileSync(resolve(outDir,relPath),payload);
    manifestObj={
      format:'yingkuang-template-feed',
      schemaVersion:2,
      revision,
      version,
      minAppVersion,
      path:relPath,
      sha256:hash(payload),
      bytes,
      templateCount:collected.length,
      notes:values.notes ?? '',
    };
  }

  const indexJson=JSON.stringify(manifestObj,null,2)+'\n';
  writeFileSync(resolve(outDir,'index.json'),indexJson);
  let signed=false;
  if(values.key) {
    const priv=createPrivateKey(read(resolve(root,values.key)));
    if(priv.asymmetricKeyType!=='ed25519') throw new Error('Custom feed signing key must be an Ed25519 private key');
    const sig=sign(null,Buffer.from(indexJson),priv).toString('base64');
    const pubDer=createPublicKey(priv).export({format:'der',type:'spki'});
    const pubB64=pubDer.subarray(pubDer.length-32).toString('base64');
    writeFileSync(resolve(outDir,'index.sig'),sig+'\n');
    writeFileSync(resolve(outDir,'public-key.txt'),pubB64+'\n');
    signed=true;
  }
  writeFileSync(resolve(outDir,'.nojekyll'),'');
  writeFileSync(
    resolve(outDir,'_headers'),
    [
      '/index.json',
      '  Cache-Control: no-cache',
      '  Access-Control-Allow-Origin: *',
      '',
      '/index.sig',
      '  Cache-Control: no-cache',
      '  Access-Control-Allow-Origin: *',
      '',
      '/releases/*',
      '  Cache-Control: public, max-age=31536000, immutable',
      '  Access-Control-Allow-Origin: *',
      '',
    ].join('\n'),
  );
  console.log(`Published custom feed ${version} (${collected.length} templates${signed ? ', signed' : ', unsigned'}) to ${outDir}`);
} else throw new Error('Usage: template-feed.mjs prepare|check|sync-bundled|build|keygen|publish-custom [options]');
