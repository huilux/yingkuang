import { parseSession, validateSession, type SessionSnapshot } from "./session-storage.ts";
import { isValidEditorDocument } from "./builtin-template-catalog.ts";
import type { EditorDocument } from "./types";
import { isProfileSource } from "./personal-profile.ts";

export type PhotoProject = {format:"yingkuang-project";version:1;id:string;name:string;savedAt:number;session:SessionSnapshot};
export const projectFileLimit = 32 * 1024 * 1024;
export const projectPhotoLimit = 10_000;
const sessionFields=["paths","collages","activeCollage","activePath","checkedPaths","documentsByPath","overridesByPath","exportSettings","activeTemplate","templateIdsByPath","dimensionsByPath","fileNamesByPath","cropsByPath","templateReferenceEpoch"] as const;

// Filter into fresh containers. The JSON round trip at the file boundary
// already detaches the nested documents from the live editor.
function projectFields(source: SessionSnapshot): SessionSnapshot {
  const result=Object.fromEntries(sessionFields.filter(key=>source[key]!==undefined).map(key=>[key,source[key]])) as SessionSnapshot;
  const paths=new Set(result.paths);
  for(const key of ["documentsByPath","overridesByPath","templateIdsByPath","dimensionsByPath","fileNamesByPath","cropsByPath"] as const) {
    if(result[key]) Object.assign(result,{[key]:Object.fromEntries(Object.entries(result[key]!).filter(([path])=>paths.has(path)))});
  }
  if(result.checkedPaths)result.checkedPaths=result.checkedPaths.filter(path=>paths.has(path));
  if(result.overridesByPath)result.overridesByPath=Object.fromEntries(Object.entries(result.overridesByPath).map(([path,values])=>[path,Object.fromEntries(Object.entries(values ?? {}).filter(([key])=>!isProfileSource(key)&&!/^brand(?:Mark|Tint):/.test(key)))]));
  return result;
}

export function projectSession(source: SessionSnapshot): SessionSnapshot {
  return parseSession(JSON.stringify(projectFields(source)));
}

export function createPhotoProject(session: SessionSnapshot, name: string, id: string=crypto.randomUUID()): PhotoProject {
  return encodePhotoProject(session, name, id).project;
}

export function projectRecord(session: SessionSnapshot, name: string, id: string): PhotoProject {
  return {
    format: "yingkuang-project", version: 1, id, name: name.trim(), savedAt: Date.now(),
    session: projectFields(session),
  };
}

// The bytes validated here are exactly the bytes handed to the native writer.
// Pretty-printing again can almost double the file size on large shoots.
export function encodePhotoProject(session: SessionSnapshot, name: string, id: string = crypto.randomUUID()) {
  const content = JSON.stringify(projectRecord(session, name, id));
  return { project: parsePhotoProject(content), content };
}

export function parsePhotoProject(source: string): PhotoProject {
  if(new TextEncoder().encode(source).length>projectFileLimit)throw new Error("项目文件超过 32 MiB，请分批保存");
  let value:unknown;try{value=JSON.parse(source);}catch{throw new Error("项目文件不是有效的 JSON");}
  if(!value || typeof value!=="object" || Array.isArray(value))throw new Error("不是映框项目文件");
  const data=value as Record<string,unknown>;
  if(data.format!=="yingkuang-project" || data.version!==1 || typeof data.id!=="string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(data.id) ||
      typeof data.name!=="string" || !data.name.trim() || data.name.length>120 || typeof data.savedAt!=="number" || !Number.isFinite(data.savedAt) || !data.session || typeof data.session!=="object")throw new Error("项目格式或版本不支持");
  const session=projectFields(validateSession(data.session));
  if(session.paths.length>projectPhotoLimit || new Set(session.paths).size!==session.paths.length || session.paths.some(path=>!path || path.length>32768 || path.includes("\0") || ["__proto__","constructor","prototype"].includes(path)))throw new Error("项目照片路径无效或超过一万张");
  return {format:"yingkuang-project",version:1,id:data.id,name:data.name.trim(),savedAt:data.savedAt,session};
}

function canonical(value: unknown): unknown {
  if(Array.isArray(value))return value.map(canonical);
  if(value && typeof value==="object")return Object.fromEntries(Object.entries(value).filter(([,value])=>value!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,value])=>[key,canonical(value)]));
  return value;
}
function hashProjectContent(content: SessionSnapshot): Promise<string> {
  return hashCanonical(JSON.stringify(canonical(content)));
}

async function hashCanonical(json: string): Promise<string> {
  const bytes=new TextEncoder().encode(json);
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  return [...new Uint8Array(hash)].map(value=>value.toString(16).padStart(2,"0")).join("");
}

/** Navigation is restored and saved, but changing only the view is not an edit. */
export function projectDigest(session: SessionSnapshot): Promise<string> {
  return contentDigest(projectSession(session));
}

// Live workspace documents are immutable. Cache the validated canonical JSON
// by identity only within this workspace, never for mutable files at the boundary.
export function createWorkspaceDigest() {
  const records = new WeakMap<EditorDocument, string>();
  return async (session: SessionSnapshot) => {
    const { documentsByPath, ...fields } = projectFields(session);
    const { activePath, activeCollage, ...rest } = parseSession(JSON.stringify(fields));
    if (!documentsByPath) return hashProjectContent(rest);

    // Enumerate integer-like keys in JSON order too, matching canonical().
    const ordered = (object: object) => Object.keys(Object.fromEntries(
      Object.keys(object).sort().map(key => [key, true]),
    ));
    const documents = ordered(documentsByPath).map(path => {
      const doc = documentsByPath[path];
      let json = records.get(doc);
      if (!json) {
        if (!isValidEditorDocument(doc)) throw new Error("工作记录中的编辑文档无效");
        json = JSON.stringify(canonical(doc));
        records.set(doc, json);
      }
      return JSON.stringify(path) + ":" + json;
    });
    const top = canonical({ ...rest, documentsByPath: {} }) as Record<string, unknown>;
    const parts = Object.entries(top).map(([key, value]) =>
      JSON.stringify(key) + ":" + (key === "documentsByPath" ? "{" + documents.join(",") + "}" : JSON.stringify(value)),
    );
    return hashCanonical("{" + parts.join(",") + "}");
  };
}

/** createPhotoProject already filtered and validated this exact save snapshot. */
export function savedProjectDigest(project: PhotoProject): Promise<string> {
  return contentDigest(project.session);
}

function contentDigest({activePath, activeCollage, ...content}: SessionSnapshot) {
  return hashProjectContent(content);
}

/** Upgrade a clean local recovery point without marking unsaved edits clean. */
export async function migrateNavigationDigest(session: SessionSnapshot): Promise<SessionSnapshot> {
  const association = session.projectInfo;
  if (!association?.savedDigest || !session.activePath) return session;
  const content = projectSession(session);
  if (await hashProjectContent(content) !== association.savedDigest) return session;
  return { ...session, projectInfo: { ...association, savedDigest: await contentDigest(content) } };
}

export const projectFilePath=(path:string)=>/\.yingkuang\.json$/i.test(path)?path:`${path}.yingkuang.json`;
export const recentProjectsKey="yingkuang-recent-projects-v1";
export type RecentProject = { path: string; name: string; openedAt: number; cover?: string };
export function readRecentProjects(): RecentProject[] {
  try {
    const source = JSON.parse(localStorage.getItem(recentProjectsKey) ?? "[]");
    if (!Array.isArray(source)) return [];
    return source.filter(item => item && typeof item.path === "string" && item.path.length < 32768 &&
      typeof item.name === "string" && item.name.length <= 120 && Number.isFinite(item.openedAt))
      .slice(0, 12).map(({ path, name, openedAt, cover }) => ({
        path, name, openedAt,
        ...(typeof cover === "string" && cover.length < 20000 && /^data:image\/jpeg;base64,[a-z0-9+/=]+$/i.test(cover) ? { cover } : {}),
      }));
  } catch { return []; }
}
