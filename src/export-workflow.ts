import { isBrandImage, resolveBrand, markTint } from "./brand-marks.ts";
import { photoContentIssues } from "./photo-issues.ts";
import type { ContactSheet } from "./contact-sheet";
import { jpegTargetIssue } from "./jpeg-target.ts";
import type { EditorDocument, ExportSettings, MetadataKey, PhotoAsset, PhotoCrop, TemplateRecord } from "./types";
import { cropPixels } from "./photo-crop.ts";
import { isProfileSource } from "./personal-profile.ts";
import { calculateGeometry, metadataValue } from "./editor-model.ts";

export type ExportIssueField = "range" | "directory" | "longEdge" | "suffix" | "quality" | "preflight";

export type ExportIssue = {
  field: ExportIssueField;
  message: string;
};

export type ExportItem = {
  sourceRevision?: string;
  previewPhotoId?: string;
  contactSheet?:ContactSheet;
  path: string;
  document: EditorDocument;
  overrides: NonNullable<PhotoAsset["overrides"]>;
  outputSuffix?: string;
  crop?: PhotoCrop;
};

export type ExportPlan = {
  items: ExportItem[];
  issues: ExportIssue[];
  sampleFileName: string;
  sampleDimensions: string;
  estimatedPixels: number;
};

export type ExportRequest = { items: ExportItem[]; settings: ExportSettings; assets?: Record<string, string> };

function exportAssetKey(value: string) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return "mark-" + (hash >>> 0).toString(16) + "-" + value.length;
}


export function formatElapsed(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(Number.isFinite(milliseconds) ? milliseconds / 1000 : 0));
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分 ${seconds % 60} 秒`;
  return `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分 ${seconds % 60} 秒`;
}

export function createExportRequest(items: ExportItem[], settings: ExportSettings): ExportRequest {
  const result = structuredClone({ items, settings: settings.suffixMode === "template" ? { ...settings, suffix: "" } : settings });
  const assets: Record<string, string> = {};
  let assetCount = 0;
  const visit = (items: ExportItem[]) => {
    for (const item of items) {
      if (item.contactSheet) visit(item.contactSheet.items);
    const values = item.overrides as Record<string, string | undefined>;
    for (const key of Object.keys(item.overrides)) {
      if (key !== "signatureImage" && !key.startsWith("brandMark:")) continue;
      const value = values[key];
      if (!value || value.length < 1024) continue;
      assetCount++;
      const asset = exportAssetKey(value);
      assets[asset] ??= value;
      values[key] = "@asset:" + asset;
    }
    }
  };
  visit(result.items);
  if (assetCount < 2) return structuredClone({ items, settings: settings.suffixMode === "template" ? { ...settings, suffix: "" } : settings });
  return Object.keys(assets).length ? { ...result, assets } : result;
}

export function retryExportRequest(request: ExportRequest, paths: Set<string>): ExportRequest {
  return createExportRequest(request.items.filter(item => paths.has(item.path)), request.settings);
}

type BuildExportPlanInput = {
  photos: PhotoAsset[];
  documents: Record<string, EditorDocument>;
  activeId: string;
  checkedIds: string[];
  settings: ExportSettings;
  templates?: Pick<TemplateRecord, "id" | "name">[];
  templateByPhoto?: Record<string, string>;
  retryPaths?: Set<string>;
};

export function templateExportSuffix(name: string): string {
  // Reserve one character for the separator; never split a Unicode code point.
  const safeName = name.replace(/[<>:"/\\|?*\u0000-\u001f\u007f-\u009f]/gu, "_").trim();
  return `-${[...(safeName || "相框")].slice(0, 79).join("")}`;
}

export function exportFileStem(photo?: Pick<PhotoAsset, "path" | "fileName">): string {
  // Native export names come from the disk path; browser imports have no path.
  const fileName = photo?.path.replace(/\\/gu, "/").split("/").pop() || photo?.fileName;
  return fileName?.replace(/\.[^.]+$/u, "") || "照片";
}

export function exportDocument(document:EditorDocument,settings:ExportSettings):EditorDocument {
  return settings.size==='exact'&&settings.width&&settings.height?{...document,frame:{...document.frame,canvasRatio:settings.width/settings.height}}:document;
}
// With severe JPEG quantization even a four-pixel dot can vanish in a single
// 8x8 block. Account for the lowest allowed quality in a target-size job.
export function minimumDotDiameter(settings:Pick<ExportSettings,"format"|"quality"|"targetKb"|"minQuality">) {
  const quality=settings.targetKb===undefined?settings.quality:settings.minQuality??40;
  return settings.format === "jpeg" && quality < 10 ? 4.5 : 2;
}

export function outputDimensions(photo:PhotoAsset,document:EditorDocument,settings:ExportSettings | {size:"original"}){
  if(settings.size==='exact')return {width:settings.width??0,height:settings.height??0};
  const crop=cropPixels(photo),geometry=calculateGeometry(photo,document);
  const original=crop.width/geometry.photo.width,requested=settings.size==='long-edge'?settings.longEdge/Math.max(geometry.width,geometry.height):original;
  const scale=settings.size==='long-edge'&&settings.noUpscale?Math.min(original,requested):requested;
  return {width:Math.max(1,Math.round(geometry.width*scale)),height:Math.max(1,Math.round(geometry.height*scale))};
}

function selectedIds(input: BuildExportPlanInput) {
  if (input.settings.range === "current") return input.activeId ? [input.activeId] : [];
  if (input.settings.range === "all") return input.photos.map(photo => photo.id);
  const checked = new Set(input.checkedIds);
  return input.photos.flatMap(photo => checked.has(photo.id) ? [photo.id] : []);
}

function validate(settings: ExportSettings, itemCount: number): ExportIssue[] {
  const issues: ExportIssue[] = [];
  const jpegIssue=jpegTargetIssue(settings);if(jpegIssue)issues.push({field:"quality",message:jpegIssue});
  if (itemCount === 0) issues.push({ field: "range", message: "当前范围没有可导出的本地照片" });
  if (!settings.directory.trim()) issues.push({ field: "directory", message: "请选择输出文件夹" });
  if (settings.size === "long-edge" && (!Number.isInteger(settings.longEdge) || settings.longEdge < 800 || settings.longEdge > 30000)) {
    issues.push({ field: "longEdge", message: "成品长边须为 800–30000 之间的整数" });
  }
  if(settings.size==='exact'&&(!Number.isInteger(settings.width)||!Number.isInteger(settings.height)||(settings.width??0)<16||(settings.height??0)<16||(settings.width??0)>30000||(settings.height??0)>30000||(settings.width??0)/(settings.height??1)<.1||(settings.width??0)/(settings.height??1)>10))issues.push({field:'longEdge',message:'精确宽高须为 16–30000 的整数，宽高比须在 1:10 至 10:1 之间'});
  if (settings.suffixMode !== "template" && ([...settings.suffix].length > 80 || /[<>:"/\\|?*\u0000-\u001f]/u.test(settings.suffix))) {
    issues.push({ field: "suffix", message: "文件名后缀不能包含路径或系统保留字符，且最多 80 个字符" });
  }
  if (!Number.isInteger(settings.quality) || settings.quality < 1 || settings.quality > 100) {
    issues.push({ field: "quality", message: "JPEG 质量须为 1–100 之间的整数" });
  }
  return issues;
}

// Snapshot only the matched local artwork. No library records enter documents,
// templates or projects, and the same assets are used when retrying a job.
function brandOverrides(photo:PhotoAsset,document:EditorDocument) {
  const values:Record<string,string>={};
  for (const layer of document.layers) {
    if(layer.source!=="brandMark"||!layer.visible) continue;
    const image=resolveBrand(layer,photo);
    if(!isBrandImage(layer.source,image)) continue;
    values["brandMark:"+layer.id]=image;
    const tint=markTint(layer,document.frame);
    if(tint)values["brandTint:"+layer.id]=tint;
  }
  return values;
}

function exportOverrides(photo: PhotoAsset, document: EditorDocument) {
  const overrides: Record<string, string> = {};
  // Personal image data is large and must only cross the IPC boundary when a
  // visible layer actually uses it. Brand assets are rebuilt per visible mark.
  for (const [key, value] of Object.entries(photo.overrides ?? {})) {
    if (key === "signatureImage" || key.startsWith("brandMark:") || key.startsWith("brandTint:")) continue;
    if (typeof value === "string") overrides[key] = value;
  }
  for (const layer of document.layers) {
    if (!layer.visible || !isProfileSource(layer.source)) continue;
    if (layer.source === "signatureImage" && photo.profile?.signatureDataUrl)
      overrides.signatureImage = photo.profile.signatureDataUrl;
    else if (isProfileSource(layer.source)) {
      const value = metadataValue(photo, layer.source as MetadataKey);
      if (value !== undefined) overrides[layer.source] = value;
    }
  }
  return overrides;
}

/** A preview uses immutable document references. A queued plan owns its snapshot. */
export function buildExportPlan(input: BuildExportPlanInput, snapshot = true): ExportPlan {
  const byId = new Map(input.photos.map((photo) => [photo.id, photo]));
  const uniqueIds = [...new Set(selectedIds(input))];
  const selectedPhotos = uniqueIds.flatMap((id) => {
    const photo = byId.get(id);
    const document = input.documents[id];
    if (!photo || !document || (input.retryPaths && !input.retryPaths.has(photo.path))) return [];
    return [{ photo, document }];
  });
  const templateNames = new Map(input.templates?.map(template => [template.id, template.name]));
  const items = selectedPhotos.map(({ photo, document }) => ({
    path: photo.path,
    ...(!photo.path ? { previewPhotoId:photo.id } : {}),
    ...(photo.sourceRevision ? { sourceRevision: photo.sourceRevision } : {}),
    document: exportDocument(document,input.settings),
    overrides: { ...exportOverrides(photo, document), ...brandOverrides(photo,document) },
    ...(photo.crop ? { crop: photo.crop } : {}),
    ...(input.settings.suffixMode === "template" ? {
      outputSuffix: templateExportSuffix(templateNames.get(input.templateByPhoto?.[photo.id] ?? "") ?? "相框"),
    } : {}),
  }));
  const issues = validate(input.settings, items.length);
  for (const {photo,document} of selectedPhotos) {
    for(const issue of photoContentIssues(photo,document).filter(issue=>issue.blocking)) {
      const layer=document.layers.find(layer=>layer.id===issue.layerId);
      issues.push({field:"preflight",message:`${photo.fileName}：${layer?.name}：${issue.message}`});
    }
  }
  const sample = selectedPhotos[0];
  const extension = input.settings.format === "png" ? "png" : "jpg";
  const stem = exportFileStem(sample?.photo);
  const dimensions = sample ? outputDimensions(sample.photo, sample.document, input.settings) : null;
  const estimatedPixels = selectedPhotos.reduce((total, { photo, document }) => {
    const output = outputDimensions(photo, document, input.settings);
    const pixels = output.width * output.height;
    if (!Number.isFinite(pixels) || pixels > 256_000_000 || output.width > 30000 || output.height > 30000) {
      issues.push({ field: "longEdge", message: `${photo.fileName}：成品单边最多 30000，像素总数最多 2.56 亿；请降低成品长边或边框尺寸` });
    }
    return total + pixels;
  }, 0);
  return {
    items: snapshot ? structuredClone(items) : items,
    issues,
    sampleFileName: `${stem}${items[0]?.outputSuffix ?? input.settings.suffix}.${extension}`,
    sampleDimensions: dimensions ? `${dimensions.width} × ${dimensions.height}` : "",
    estimatedPixels,
  };
}
