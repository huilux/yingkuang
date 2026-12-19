import { restoreDocumentFonts } from "./font-families.ts";
import { parseCollages, type StoredCollage } from "./collage/library.ts";
import { isValidEditorDocument } from "./builtin-template-catalog.ts";
import { isValidPhotoCrop } from "./photo-crop.ts";
import type { EditorDocument, ExportSettings, PhotoAsset, PhotoCrop } from "./types";
import {remapTemplateReference,templateReferenceEpoch,type TemplateReferenceMigration} from "./template-references.ts";

export type SessionSnapshot = {
  paths: string[];
  /** Recovery only. These fields never enter saved or portable projects. */
  importProgress?: { completed: number; total: number; imported?: number; start?: number };
  importBase?: string;
  activePath?: string;
  collages?: StoredCollage[];
  activeCollage?: string;
  checkedPaths?: string[];
  documentsByPath?: Record<string, EditorDocument>;
  overridesByPath?: Record<string, PhotoAsset["overrides"]>;
  exportSettings?: Partial<ExportSettings>;
  activeTemplate?: string;
  templateIdsByPath?: Record<string, string>;
  /** Local recovery only. A project or a template must not carry file digests. */
  sourceRevisionsByPath?: Record<string, string>;
  dimensionsByPath?: Record<string, { width: number; height: number }>;
  /** Original display names when portable-copy collisions rename a physical file. */
  fileNamesByPath?: Record<string, string>;
  cropsByPath?: Record<string, PhotoCrop>;
  templateReferenceEpoch?:number;
  projectInfo?: ProjectInfo;
};
export type ProjectInfo = { id:string; name:string; path:string; savedDigest?:string };

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const string = (value: unknown): value is string => typeof value === "string";
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(string);

export function parseSession(source: string | null): SessionSnapshot {
  return validateSession(JSON.parse(source ?? "{}"));
}

// Project files already contain a parsed session. Share the validation pass
// without encoding and decoding every photograph's document a second time.
export function validateSession(value: unknown): SessionSnapshot {
  if (!record(value) || (value.paths !== undefined && !strings(value.paths)) ||
      (value.checkedPaths !== undefined && !strings(value.checkedPaths)) ||
      (value.activePath !== undefined && !string(value.activePath)) ||
      (value.activeTemplate !== undefined && !string(value.activeTemplate))) throw new Error("工作记录格式不正确");
  if(value.templateReferenceEpoch!==undefined && (!Number.isSafeInteger(value.templateReferenceEpoch) || Number(value.templateReferenceEpoch)<0))throw new Error("模板引用版本无效");
  const info=value.projectInfo;
  const progress = value.importProgress;
  if (progress !== undefined && (!record(progress) || !Number.isSafeInteger(progress.completed) ||
      !Number.isSafeInteger(progress.total) || Number(progress.completed) < 0 ||
      Number(progress.total) < Number(progress.completed))) throw new Error("工作记录中的导入进度无效");
  if (record(progress) && progress.start !== undefined &&
      (!Number.isSafeInteger(progress.start) || Number(progress.start) < 0 ||
        Number(progress.start) > (value.paths?.length ?? 0))) throw new Error("工作记录中的导入起点无效");
  if (record(progress) && progress.imported !== undefined &&
      (!Number.isSafeInteger(progress.imported) || Number(progress.imported) < 0 ||
        Number(progress.imported) > Number(progress.completed))) throw new Error("工作记录中的已导入数量无效");
  if (value.importBase !== undefined && (!string(value.importBase) || !/^[a-f0-9]{64}$/.test(value.importBase)))
    throw new Error("工作记录中的导入检查点无效");
  if(info!==undefined && (!record(info) || !["id","name","path"].every(key=>string(info[key])) ||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(info.id as string) || !(info.name as string).trim() || (info.name as string).length>120 ||
      (info.savedDigest!==undefined && (typeof info.savedDigest!=="string" || !/^[a-f0-9]{64}$/.test(info.savedDigest)))))throw new Error("项目关联记录无效");
  for (const key of ["documentsByPath", "overridesByPath", "templateIdsByPath", "dimensionsByPath", "fileNamesByPath", "cropsByPath", "sourceRevisionsByPath"] as const) {
    const entries = value[key];
    if (entries === undefined) continue;
    if (!record(entries)) throw new Error("工作记录字段不完整");
    for (const entry of Object.values(entries)) {
      if (key === "cropsByPath" && !isValidPhotoCrop(entry)) throw new Error("工作记录中的裁切区域无效");
      if (key === "documentsByPath" && !isValidEditorDocument(entry)) throw new Error("工作记录中的编辑文档无效");
      if (key === "overridesByPath" && (!record(entry) || !Object.values(entry).every(string))) throw new Error("工作记录中的文字覆盖无效");
      if (key === "templateIdsByPath" && !string(entry)) throw new Error("工作记录中的模板关联无效");
      if (key === "sourceRevisionsByPath" && (!string(entry) || !entry || entry.length > 128)) throw new Error("工作记录中的原片版本无效");
      if (key === "fileNamesByPath" && (!string(entry) || !entry || entry.length > 1024 || /[\\/\0]/u.test(entry) || entry === "." || entry === "..")) throw new Error("工作记录中的照片文件名无效");
      if (key === "dimensionsByPath" && (!record(entry) || ![entry.width, entry.height].every(size => typeof size === "number" && Number.isInteger(size) && size > 0))) throw new Error("工作记录中的照片尺寸无效");
    }
  }
  if (value.exportSettings !== undefined) {
    if (!record(value.exportSettings)) throw new Error("导出设置格式不正确");
    const settings = value.exportSettings;
    const enums: Record<string, string[]> = {
      format: ["jpeg", "png"], size: ["original", "long-edge", "exact"], metadata: ["none", "basic", "supported"],
      range: ["current", "selected", "all"], collision: ["number", "skip"], pngCompression: ["fast", "standard", "small"],
      suffixMode: ["custom", "template"],
    };
    for (const [key, choices] of Object.entries(enums)) {
      if (settings[key] !== undefined && !choices.includes(settings[key] as string)) throw new Error("导出设置包含不支持的选项");
    }
    for (const key of ["directory", "suffix"]) if (settings[key] !== undefined && !string(settings[key])) throw new Error("导出路径或后缀无效");
    for (const key of ["quality", "longEdge", "width", "height", "targetKb", "minQuality"]) if (settings[key] !== undefined && (typeof settings[key] !== "number" || !Number.isFinite(settings[key]))) throw new Error("导出尺寸或质量无效");
    for (const key of ["includeGps", "noUpscale"]) if (settings[key] !== undefined && typeof settings[key] !== "boolean") throw new Error("导出开关设置无效");
  }
  // Older projects already store each photo's edits in documentsByPath.
  // Discard retired template copies on read so they cannot be saved again.
  const session: Record<string, unknown> = { ...value, paths: value.paths ?? [] };
  if (value.collages !== undefined) {
    const sheets = parseCollages(value.collages, value.paths?.length ?? 0);
    if (sheets.length) session.collages = sheets;
    else delete session.collages;
    if (!sheets.some(sheet => sheet.id === value.activeCollage)) delete session.activeCollage;
  } else delete session.activeCollage;
  delete session.templateSnapshots;
  delete session.templateSnapshotByPath;
  for (const doc of Object.values((session as SessionSnapshot).documentsByPath ?? {})) {
    if (doc) restoreDocumentFonts(doc);
  }
  return session as SessionSnapshot;
}

export function migrateSessionTemplateReferences(session:SessionSnapshot,migrations:TemplateReferenceMigration[]):SessionSnapshot {
  const previous=session.templateReferenceEpoch??0;
  const epoch=templateReferenceEpoch(migrations);
  if(previous>=epoch)return session;
  return {...session,templateReferenceEpoch:epoch,
    ...(session.activeTemplate?{activeTemplate:remapTemplateReference(session.activeTemplate,migrations,previous)}:{}),
    ...(session.templateIdsByPath?{templateIdsByPath:Object.fromEntries(Object.entries(session.templateIdsByPath).map(([path,id])=>[path,remapTemplateReference(id,migrations,previous)]))}:{}),
  };
}

export function relocateSessionPaths(session:SessionSnapshot,pairs:{oldPath:string;newPath:string}[]):SessionSnapshot {
  const paths=new Set(session.paths),mapping=new Map<string,string>();
  for(const {oldPath,newPath}of pairs){
    if(!paths.has(oldPath)||mapping.has(oldPath))throw new Error("原照片已不在当前工作记录中或重复指定");
    if(!newPath||newPath.includes("\0")||["__proto__","constructor","prototype"].includes(newPath))throw new Error("新的照片路径无效");
    mapping.set(oldPath,newPath);
  }
  const mapped=session.paths.map(path=>mapping.get(path)??path);
  if(new Set(mapped).size!==mapped.length)throw new Error("所选照片已在当前批次中，请选择对应的原图");
  const next=structuredClone(session);next.paths=mapped;
  if(next.activePath)next.activePath=mapping.get(next.activePath)??next.activePath;
  if(next.checkedPaths)next.checkedPaths=next.checkedPaths.map(path=>mapping.get(path)??path);
  for(const key of ["documentsByPath","overridesByPath","templateIdsByPath","dimensionsByPath","fileNamesByPath","cropsByPath","sourceRevisionsByPath"] as const){
    const entries=next[key];if(!entries)continue;
    const moves=pairs.filter(pair=>Object.prototype.hasOwnProperty.call(entries,pair.oldPath)).map(pair=>({...pair,value:entries[pair.oldPath]}));
    for(const pair of moves)if(pair.oldPath!==pair.newPath)delete entries[pair.oldPath];
    for(const pair of moves)Object.defineProperty(entries,pair.newPath,{value:pair.value,enumerable:true,writable:true,configurable:true});
  }
  return next;
}
export function relocateSessionPath(session:SessionSnapshot,oldPath:string,newPath:string):SessionSnapshot {
  return relocateSessionPaths(session,[{oldPath,newPath}]);
}
