import { parseSession, type SessionSnapshot } from "./session-storage.ts";
import type { TemplateRecord } from "./types";
import { isProfileSource } from "./personal-profile.ts";

export type PhotoProject = {format:"yingkuang-project";version:1;id:string;name:string;savedAt:number;session:SessionSnapshot};
const sessionFields=["paths","activePath","checkedPaths","documentsByPath","overridesByPath","exportSettings","activeTemplate","templateIdsByPath","dimensionsByPath","fileNamesByPath","cropsByPath","templateReferenceEpoch","templateSnapshots","templateSnapshotByPath"] as const;

/** Include only this project's records; never pack photos, fonts or local libraries. */
export function projectSession(source: SessionSnapshot): SessionSnapshot {
  const result=Object.fromEntries(sessionFields.filter(key=>source[key]!==undefined).map(key=>[key,structuredClone(source[key])])) as SessionSnapshot;
  const paths=new Set(result.paths);
  for(const key of ["documentsByPath","overridesByPath","templateIdsByPath","dimensionsByPath","fileNamesByPath","cropsByPath","templateSnapshotByPath"] as const) {
    if(result[key]) Object.assign(result,{[key]:Object.fromEntries(Object.entries(result[key]!).filter(([path])=>paths.has(path)))});
  }
  if(result.checkedPaths)result.checkedPaths=result.checkedPaths.filter(path=>paths.has(path));
  if(result.overridesByPath)result.overridesByPath=Object.fromEntries(Object.entries(result.overridesByPath).map(([path,values])=>[path,Object.fromEntries(Object.entries(values ?? {}).filter(([key])=>!isProfileSource(key)))]));
  if(result.templateSnapshots) {
    const used=new Set(Object.values(result.templateSnapshotByPath ?? {}));
    result.templateSnapshots=Object.fromEntries(Object.entries(result.templateSnapshots).filter(([key])=>used.has(key)).map(([key,template])=>[key,{...template,cover:"/demo.jpg"}]));
  }
  if(!Object.keys(result.templateSnapshotByPath ?? {}).length){delete result.templateSnapshotByPath;delete result.templateSnapshots;}
  return parseSession(JSON.stringify(result));
}

export function createPhotoProject(session: SessionSnapshot, templates: TemplateRecord[], name: string, id: string=crypto.randomUUID()): PhotoProject {
  const snapshot=projectSession(session),refs={...snapshot.templateSnapshotByPath},snapshots={...snapshot.templateSnapshots};
  const byTemplate=new Map<string,string>();
  for(const path of snapshot.paths) {
    if(refs[path])continue;
    const template=templates.find(template=>template.id===snapshot.templateIdsByPath?.[path]);
    if(!template)continue;
    let key=byTemplate.get(template.id);
    if(!key){key=`snapshot-${crypto.randomUUID()}`;byTemplate.set(template.id,key);snapshots[key]={...structuredClone(template),cover:"/demo.jpg"};}
    Object.defineProperty(refs,path,{value:key,enumerable:true,writable:true,configurable:true});
  }
  snapshot.templateSnapshots=snapshots;snapshot.templateSnapshotByPath=refs;
  return parsePhotoProject(JSON.stringify({format:"yingkuang-project",version:1,id,name:name.trim(),savedAt:Date.now(),session:snapshot}));
}

export function parsePhotoProject(source: string): PhotoProject {
  if(new TextEncoder().encode(source).length>32*1024*1024)throw new Error("项目文件超过 32 MB");
  let value:unknown;try{value=JSON.parse(source);}catch{throw new Error("项目文件不是有效的 JSON");}
  if(!value || typeof value!=="object" || Array.isArray(value))throw new Error("不是映框项目文件");
  const data=value as Record<string,unknown>;
  if(data.format!=="yingkuang-project" || data.version!==1 || typeof data.id!=="string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(data.id) ||
      typeof data.name!=="string" || !data.name.trim() || data.name.length>120 || typeof data.savedAt!=="number" || !Number.isFinite(data.savedAt) || !data.session || typeof data.session!=="object")throw new Error("项目格式或版本不支持");
  const session=projectSession(parseSession(JSON.stringify(data.session)));
  if(session.paths.length>10000 || new Set(session.paths).size!==session.paths.length || session.paths.some(path=>!path || path.length>32768 || path.includes("\0") || ["__proto__","constructor","prototype"].includes(path)))throw new Error("项目照片路径无效或超过一万张");
  return {format:"yingkuang-project",version:1,id:data.id,name:data.name.trim(),savedAt:data.savedAt,session};
}

function canonical(value: unknown): unknown {
  if(Array.isArray(value))return value.map(canonical);
  if(value && typeof value==="object")return Object.fromEntries(Object.entries(value).filter(([,value])=>value!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,value])=>[key,canonical(value)]));
  return value;
}
export async function projectDigest(session: SessionSnapshot): Promise<string> {
  const bytes=new TextEncoder().encode(JSON.stringify(canonical(projectSession(session))));
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  return [...new Uint8Array(hash)].map(value=>value.toString(16).padStart(2,"0")).join("");
}

export const projectFilePath=(path:string)=>/\.yingkuang\.json$/i.test(path)?path:`${path}.yingkuang.json`;
export const recentProjectsKey="yingkuang-recent-projects-v1";
export type RecentProject={path:string;name:string;openedAt:number};
export function readRecentProjects(): RecentProject[] {
  try {const source=JSON.parse(localStorage.getItem(recentProjectsKey)??"[]");return Array.isArray(source)?source.filter(item=>item && typeof item.path==="string" && item.path.length<32768 && typeof item.name==="string" && item.name.length<=120 && Number.isFinite(item.openedAt)).slice(0,12):[];}catch{return [];}
}
