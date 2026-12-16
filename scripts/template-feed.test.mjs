import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash,createPublicKey,verify} from 'node:crypto';
import {parseOfficialCatalog,parseTemplateIndex,unpackOfficialTemplates,officialTemplateConfig,prepareOfficialCatalog} from '../src/official-templates.ts';
import {
  mergeTemplatesWithSources,namespacedSourceTemplateId,slugifySourceId,
  sourceDisplayName,unpackSourceTemplates,validateSourceForm,
} from '../src/template-sources.ts';
import {serializeTemplateBackup} from '../src/template-library.ts';

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const latest=parseTemplateIndex(read('../template-feed/index.json'));
const pack=JSON.parse(read(`../template-feed/releases/${latest.version}/official-templates.json`));
test('the official authoring source reproduces the current signed release without a private key',()=>{
  const source = parseOfficialCatalog(read('../templates/official.json'));
  const prepared = prepareOfficialCatalog(source.templates, source.defaultTemplateId, latest.version, latest.revision);
  const payload = JSON.stringify(prepared, null, 2) + '\n';
  assert.equal(createHash('sha256').update(payload).digest('hex'), latest.sha256,
    'templates/official.json 与当前发布目录不同，请核对源文件并生成新的模板版本');
});
test('publishing a personal backup removes embedded photos and all unknown private fields',()=>{
  const {catalog}=unpackOfficialTemplates(pack);
  const source=structuredClone(catalog.templates);
  source[0].cover='data:image/png;base64,cHJpdmF0ZQ==';source[0].privatePath='/private/photo.jpg';
  source[0].layouts.landscape.layers[0].privateMetadata='PRIVATE-CONTENT';
  const result=JSON.stringify(prepareOfficialCatalog(source,catalog.defaultTemplateId,'new-version',2));
  assert.ok(!result.includes('cHJpdmF0ZQ==') && !result.includes('/private/photo.jpg') && !result.includes('PRIVATE-CONTENT'));
});
test('latest published offline package matches the signed feed index and uses offline fonts',()=>{
  const {index,catalog}=unpackOfficialTemplates(pack);
  assert.equal(pack.index,read('../template-feed/index.json'));
  assert.equal(pack.signature,read('../template-feed/index.sig').trim());
  assert.equal(createHash('sha256').update(pack.catalog).digest('hex'),index.sha256);
  const key=createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),Buffer.from(officialTemplateConfig.publicKey,'base64')]),type:'spki',format:'der'});
  assert.equal(verify(null,Buffer.from(pack.index),key,Buffer.from(pack.signature,'base64')),true);
  assert.equal(verify(null,Buffer.from(pack.index+' '),key,Buffer.from(pack.signature,'base64')),false);
  assert.equal(catalog.templates.length,index.templateCount);
  assert.ok(catalog.templates.every(t=>t.builtIn && !t.sourceId && t.cover==='/demo.jpg' && t.layouts.landscape && t.layouts.portrait));
});
test('remote feed rejects traversal, oversized payloads, external pictures, local photo covers and imported fonts',()=>{
  const index=JSON.parse(pack.index);
  for(const patch of [{path:'../private.json'},{bytes:2*1024*1024+1},{revision:Infinity},{version:'../x'},{fonts:['Remote Font']}])assert.throws(()=>parseTemplateIndex(JSON.stringify({...index,...patch})));
  for(const mutate of [c=>{c.templates[0].cover='https://example.com/photo.jpg';},c=>{c.templates[0].cover='data:image/png;base64,aA==';},c=>{c.templates[0].layouts.landscape.layers[0].fontFamily='YingkuangFontPrivate';}]) {
    const catalog=JSON.parse(pack.catalog);mutate(catalog);assert.throws(()=>parseOfficialCatalog(JSON.stringify(catalog)));
  }
});

test('bundled offline snapshot matches its own signed package independently of the latest feed',()=>{
  const bundled=JSON.parse(read('../src/data/bundled-template-package.json'));
  const {index,catalog}=unpackOfficialTemplates(bundled);
  assert.equal(index.version,officialTemplateConfig.bundledVersion);
  assert.equal(index.revision,officialTemplateConfig.bundledRevision);
  assert.deepEqual(catalog,JSON.parse(read('../src/data/builtin-templates.json')));
  assert.deepEqual(bundled,JSON.parse(read(`../template-feed/releases/${index.version}/official-templates.json`)));
});

test('custom source helpers namespace IDs cleanly, merge enabled sources only, and validate form inputs',()=>{
  const {catalog}=unpackOfficialTemplates(pack);
  const sample=structuredClone(catalog.templates[0]);
  sample.id='film-classic';
  sample.name='胶片经典';
  sample.builtIn=false;
  const cachedJson=serializeTemplateBackup([sample],sample.id);
  const enabledState={
    config:{id:'my-r2',name:'我的 R2 源',kind:'remote',url:'https://cdn.example.com/feed/',publicKey:null,enabled:true,allowInsecureLocal:false},
    current:{format:'yingkuang-source-cache',version:1,sourceId:'my-r2',feedVersion:'2026.12.1',revision:1,notes:'',sha256:'0'.repeat(64),etag:null,syncedAt:1,verifiedSignature:false,mode:'https-feed',catalog:cachedJson,templateCount:1},
    previousVersion:null,issue:null,
  };
  const disabledState={...enabledState,config:{...enabledState.config,id:'off-src',enabled:false}};

  assert.equal(slugifySourceId('Official',['official']),'source');
  assert.equal(slugifySourceId('My CDN',['my-cdn']),'my-cdn-2');
  const namespaced=namespacedSourceTemplateId('my-r2','film-classic');
  assert.equal(namespaced,'src_my-r2__film-classic');

  const unpacked=unpackSourceTemplates(enabledState);
  assert.equal(unpacked.length,1);
  assert.equal(unpacked[0].id,namespaced);
  assert.equal(unpacked[0].sourceId,'my-r2');
  assert.equal(unpacked[0].builtIn,false);
  assert.equal(unpackSourceTemplates(disabledState).length,0);

  const synced = [enabledState,disabledState].flatMap(unpackSourceTemplates);
  assert.equal(synced[0], unpacked[0]);
  const updated = {...enabledState, current: {...enabledState.current,
    catalog: serializeTemplateBackup([{...sample, name:"新版"}],sample.id)}};
  assert.equal(unpackSourceTemplates(updated)[0].name, "新版");
  const merged=mergeTemplatesWithSources(catalog.templates,synced);
  assert.equal(merged.at(-1), synced[0]);
  assert.equal(merged.length,catalog.templates.length+1);
  assert.equal(sourceDisplayName(merged.at(-1),[enabledState]),'我的 R2 源');

  assert.match(validateSourceForm({name:'',kind:'remote',url:'https://a.com',publicKey:'',allowInsecureLocal:false}),/名称/);
  assert.match(validateSourceForm({name:'Test',kind:'remote',url:'http://a.com/x.json',publicKey:'',allowInsecureLocal:false}),/https/);
  assert.equal(validateSourceForm({name:'Local Dev',kind:'remote',url:'http://127.0.0.1:8080/index.json',publicKey:'',allowInsecureLocal:true}),'');
  assert.equal(validateSourceForm({name:'Folder',kind:'local',url:'/tmp/tpl',publicKey:'',allowInsecureLocal:false}),'');
});

test('CLI keygen and publish-custom generate signed multi-pack CDN output with Cloudflare _headers',()=>{
  const dir=mkdtempSync(join(tmpdir(),'yingkuang-custom-feed-'));
  try {
    const keyDir=join(dir,'keys');
    const outDir=join(dir,'site');
    execFileSync(process.execPath,[new URL('./template-feed.mjs',import.meta.url).pathname,'keygen','--output',keyDir]);
    assert.ok(existsSync(join(keyDir,'private.pem')));
    const pubB64=readFileSync(join(keyDir,'public-key.txt'),'utf8').trim();
    assert.equal(Buffer.from(pubB64,'base64').length,32);

    execFileSync(process.execPath,[
      new URL('./template-feed.mjs',import.meta.url).pathname,
      'publish-custom',
      '--source','src/data/builtin-templates.json',
      '--output',outDir,
      '--version','2026.12.1',
      '--revision','1',
      '--notes','自定义分类分包',
      '--split-by-category',
      '--key',join(keyDir,'private.pem'),
    ]);
    const indexText=readFileSync(join(outDir,'index.json'),'utf8');
    const sigText=readFileSync(join(outDir,'index.sig'),'utf8').trim();
    const manifest=JSON.parse(indexText);
    assert.equal(manifest.schemaVersion,2);
    assert.equal(manifest.minAppVersion,'0.6.0-beta.3');
    assert.equal(manifest.templateCount,JSON.parse(read('../src/data/builtin-templates.json')).templates.length);
    assert.ok(Array.isArray(manifest.packs) && manifest.packs.length>=2);
    const key=createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),Buffer.from(pubB64,'base64')]),type:'spki',format:'der'});
    assert.equal(verify(null,Buffer.from(indexText),key,Buffer.from(sigText,'base64')),true);
    for(const p of manifest.packs) {
      const content=readFileSync(join(outDir,p.path),'utf8');
      assert.equal(createHash('sha256').update(content).digest('hex'),p.sha256);
      assert.equal(Buffer.byteLength(content),p.bytes);
    }
    const headers=readFileSync(join(outDir,'_headers'),'utf8');
    assert.ok(headers.includes('Cache-Control: no-cache') && headers.includes('immutable'));
    const publish = [new URL('./template-feed.mjs',import.meta.url).pathname, 'publish-custom',
      '--source','templates/official.json', '--output',join(dir,'single')];
    execFileSync(process.execPath, publish);
    assert.equal(JSON.parse(readFileSync(join(dir,'single','index.json'),'utf8')).minAppVersion,'0.6.0-beta.3');
    assert.throws(() => execFileSync(process.execPath, [...publish, '--min-app-version','0.6.0-beta.2'],
      {stdio:'pipe'}), /require --min-app-version 0.6.0-beta.3/);
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
});
