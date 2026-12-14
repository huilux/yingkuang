import { relocateSessionPaths, type SessionSnapshot } from './session-storage.ts';
import type { PhotoProject } from './project-files.ts';
import type { EditorDocument, PhotoAsset } from './types.ts';
import { expandTextPattern } from './text-options.ts';
import { isNonTextSource } from './layer-graphics.ts';

const parts=(path:string)=>path.replace(/\\/g,'/').split('/').filter(Boolean);
const absolute=(path:string)=>path.startsWith('/')||/^[A-Za-z]:[\\/]/.test(path)||path.startsWith('\\\\');
/** Relative originals stay inside the portable project's folder. */
export function resolveProjectLocations(project:PhotoProject,file:string):PhotoProject {
  const base=file.replace(/\\/g,'/').replace(/\/[^/]*$/,'');
  const pairs=project.session.paths.flatMap(path=>{
    if(absolute(path))return [];
    const segments=parts(path);
    if(!segments.length||segments.some(part=>part==='..'||part==='.'||part.includes(':'))||path.includes('\0'))throw new Error('便携项目的相对照片路径无效');
    return [{oldPath:path,newPath:`${base}/${segments.join('/')}`}];
  });
  return pairs.length?{...project,session:relocateSessionPaths(project.session,pairs)}:project;
}
export function matchRelocationPaths(missing:string[],candidates:string[],occupied:string[]=[]) {
  type Node={children:Map<string,Node>;count:number;path?:string};
  const root:Node={children:new Map(),count:0},occupiedSet=new Set(occupied);
  for(const path of new Set(candidates))if(!occupiedSet.has(path)){
    let node=root;for(const part of parts(path).reverse()){
      let child=node.children.get(part);if(!child){child={children:new Map(),count:0};node.children.set(part,child);}
      child.count++;child.path=child.count===1?path:undefined;node=child;
    }
  }
  const matches:{oldPath:string;newPath:string}[]=[],unresolved:string[]=[];
  for(const oldPath of missing){
    let node=root;for(const part of parts(oldPath).reverse()){const child=node.children.get(part);if(!child)break;node=child;}
    if(node.path&&node.count===1)matches.push({oldPath,newPath:node.path});else unresolved.push(oldPath);
  }
  const used=new Map<string,number>();matches.forEach(pair=>used.set(pair.newPath,(used.get(pair.newPath)??0)+1));
  return {matches:matches.filter(pair=>{if(used.get(pair.newPath)===1)return true;unresolved.push(pair.oldPath);return false;}),unresolved};
}

export function validateRelocationDimensions(session:SessionSnapshot,pairs:{oldPath:string;photo:PhotoAsset}[]){
  return pairs.filter(({oldPath,photo})=>{const size=session.dimensionsByPath?.[oldPath];return !size||size.width===photo.width&&size.height===photo.height;});
}
export function projectDependencies(documents:Pick<EditorDocument,"layers">[],availableFonts:string[],profile:PhotoAsset['profile'],missing:number,fontLabels:Record<string,string>={}){
  const fonts=new Set<string>(),fields=new Set<string>();
  for(const document of documents)for(const layer of document.layers){
    if(!isNonTextSource(layer.source))for(const family of layer.fontFamily.split(',').map(name=>name.trim()))if(family.startsWith('YingkuangFont'))fonts.add(family);
    if(['profileName','profileCopyright','signatureImage'].includes(layer.source))fields.add(layer.source);
    if(layer.source==='custom'&&layer.textOptions?.variables)expandTextPattern(layer.customValue,source=>{
      if(source==='profileName'||source==='profileCopyright')fields.add(source);
      return 'value';
    },layer.textOptions);
  }
  return {missingOriginals:missing,customFonts:[...fonts].map(family=>({family,label:fontLabels[family]??family,available:availableFonts.includes(family)})),personalFields:[...fields].map(source=>({source,available:!!(source==='profileName'?profile?.name?.trim():source==='profileCopyright'?profile?.copyright?.trim():profile?.signatureDataUrl)}))};
}
