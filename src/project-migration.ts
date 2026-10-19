import { relocateSessionPath, type SessionSnapshot } from './session-storage.ts';
import type { PhotoProject } from './project-files.ts';
import type { EditorDocument, PhotoAsset } from './types.ts';

const parts=(path:string)=>path.replace(/\\/g,'/').split('/').filter(Boolean);
const absolute=(path:string)=>path.startsWith('/')||/^[A-Za-z]:[\\/]/.test(path)||path.startsWith('\\\\');
/** Relative originals stay inside the portable project's folder. */
export function resolveProjectLocations(project:PhotoProject,file:string):PhotoProject {
  const base=file.replace(/\\/g,'/').replace(/\/[^/]*$/,'');
  let session=project.session;
  for(const path of session.paths)if(!absolute(path)){
    const segments=parts(path);
    if(!segments.length||segments.some(part=>part==='..'||part==='.'||part.includes(':'))||path.includes('\0'))throw new Error('便携项目的相对照片路径无效');
    session=relocateSessionPath(session,path,`${base}/${segments.join('/')}`);
  }
  return {...project,session};
}
export function matchRelocationPaths(missing:string[],candidates:string[],occupied:string[]=[]) {
  const available=[...new Set(candidates)].filter(path=>!occupied.includes(path));
  const matches:{oldPath:string;newPath:string}[]=[],unresolved:string[]=[];
  for(const oldPath of missing){
    const old=parts(oldPath);
    let best=0,winners:string[]=[];
    for(const path of available){const next=parts(path);let score=0;while(score<Math.min(old.length,next.length)&&old[old.length-1-score]===next[next.length-1-score])score++;
      if(score>best){best=score;winners=[path];}else if(score&&score===best)winners.push(path);
    }
    if(winners.length===1)matches.push({oldPath,newPath:winners[0]});else unresolved.push(oldPath);
  }
  const used=new Map<string,number>();matches.forEach(pair=>used.set(pair.newPath,(used.get(pair.newPath)??0)+1));
  return {matches:matches.filter(pair=>{if(used.get(pair.newPath)===1)return true;unresolved.push(pair.oldPath);return false;}),unresolved};
}
export function validateRelocationDimensions(session:SessionSnapshot,pairs:{oldPath:string;photo:PhotoAsset}[]){
  return pairs.filter(({oldPath,photo})=>{const size=session.dimensionsByPath?.[oldPath];return !size||size.width===photo.width&&size.height===photo.height;});
}
export function projectDependencies(documents:EditorDocument[],availableFonts:string[],profile:PhotoAsset['profile'],missing:number){
  const fonts=new Set<string>(),fields=new Set<string>();
  for(const document of documents)for(const layer of document.layers){
    for(const family of layer.fontFamily.split(',').map(name=>name.trim()))if(family.startsWith('YingkuangFont'))fonts.add(family);
    if(['profileName','profileCopyright','signatureImage'].includes(layer.source))fields.add(layer.source);
    if(layer.source==='custom'&&layer.textOptions?.variables)for(const source of ['profileName','profileCopyright'])if(layer.customValue.includes(`{${source}`))fields.add(source);
  }
  return {missingOriginals:missing,customFonts:[...fonts].map(family=>({family,available:availableFonts.includes(family)})),personalFields:[...fields].map(source=>({source,available:!!(source==='profileName'?profile?.name:source==='profileCopyright'?profile?.copyright:profile?.signatureDataUrl)}))};
}
