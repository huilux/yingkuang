import { resolveBrand } from "./brand-marks.ts";
import { expandTextPattern } from "./text-options.ts";
import type {
  CanvasGeometry,
  EditorDocument,
  MetadataKey,
  PhotoAsset,
  TemplateRecord,
  Rect,
  WatermarkLayer,
} from "./types";
import { builtInDefaultTemplateId, builtInTemplates } from "./builtin-template-catalog.ts";
import { cropPixels, photoOrientation } from "./photo-crop.ts";
export { photoOrientation };
import { isProfileSource } from "./personal-profile.ts";
import {
  defaultMarkOptions,
  defaultPaletteOptions,
  defaultShapeOptions,
  isGraphicSource,
  isNonTextSource,
} from "./layer-graphics.ts";

export { builtInTemplates };

export type MetadataOption = {
  source: MetadataKey | "custom" | "shape" | "paletteStrip" | "vectorMark";
  label: string;
  sourceLabel: string;
  value?: string;
};

export const metadataOptions: MetadataOption[] = [
  { source: "camera", label: "相机型号", sourceLabel: "EXIF Make + Model" },
  { source: "make", label: "相机厂商", sourceLabel: "EXIF Make" },
  { source: "model", label: "机身型号", sourceLabel: "EXIF Model" },
  { source: "lens", label: "镜头型号", sourceLabel: "EXIF LensModel / LensSpecification" },
  { source: "focalLength", label: "焦距", sourceLabel: "EXIF FocalLength" },
  { source: "aperture", label: "光圈", sourceLabel: "EXIF FNumber" },
  { source: "shutter", label: "快门", sourceLabel: "EXIF ExposureTime" },
  { source: "iso", label: "ISO", sourceLabel: "EXIF PhotographicSensitivity" },
  { source: "capturedAt", label: "拍摄时间", sourceLabel: "EXIF DateTimeOriginal" },
  { source: "capturedDate", label: "拍摄日期", sourceLabel: "EXIF DateTimeOriginal · 日期" },
  { source: "capturedTime", label: "拍摄时刻", sourceLabel: "EXIF DateTimeOriginal · 时间" },
  { source: "exposureBias", label: "曝光补偿", sourceLabel: "EXIF ExposureBiasValue" },
  { source: "whiteBalance", label: "白平衡", sourceLabel: "EXIF WhiteBalance" },
  { source: "meteringMode", label: "测光模式", sourceLabel: "EXIF MeteringMode" },
  { source: "exposureProgram", label: "曝光模式", sourceLabel: "EXIF ExposureProgram" },
  { source: "focalLength35mm", label: "35mm 等效焦距", sourceLabel: "EXIF FocalLengthIn35mmFilm" },
  { source: "artist", label: "作者", sourceLabel: "EXIF Artist" },
  { source: "copyright", label: "版权", sourceLabel: "EXIF Copyright" },
  { source: "fileName", label: "文件名", sourceLabel: "文件属性 FileName" },
  { source: "dimensions", label: "照片尺寸", sourceLabel: "图像属性 Width × Height" },
  { source: "profileName", label: "个人姓名", sourceLabel: "本机个人署名" },
  { source: "profileCopyright", label: "个人版权", sourceLabel: "本机个人署名" },
  { source: "signatureImage", label: "图片签名", sourceLabel: "本机当前图片签名" },
  { source: "brandMark", label: "品牌标识", sourceLabel: "本机标识库 · 按厂商匹配" },
  { source: "shape", label: "装饰线条 / 色块", sourceLabel: "几何分割线、矩形与细线框" },
  { source: "paletteStrip", label: "电影色卡条", sourceLabel: "自动提取当前照片主色" },
  { source: "vectorMark", label: "摄影徽标图形", sourceLabel: "内置矢量图标或自定义图形" },
  { source: "custom", label: "自定义文字", sourceLabel: "手动输入" },
];

export function formatCapturedAt(value: string): string {
  return value.trim().replace(/^(\d{4}):(\d{2}):(\d{2})(?=\s|$)/, "$1-$2-$3");
}

export function metadataValue(photo: PhotoAsset, source: MetadataKey): string | undefined {
  if (source === "brandMark") return photo.overrides?.make ?? photo.metadata.make;
  if (source === "profileName") return photo.profile?.name;
  if (source === "profileCopyright") return photo.profile?.copyright;
  if (source === "signatureImage") return photo.profile?.signatureDataUrl;
  const direct = photo.metadata[source];
  if (direct) return source === "capturedAt" ? formatCapturedAt(direct) : direct;
  if (source === "fileName") return photo.fileName;
  if (source === "dimensions") return `${photo.width} × ${photo.height}`;
  if (source === "capturedDate" || source === "capturedTime") {
    const capturedAt = photo.metadata.capturedAt;
    if (!capturedAt) return undefined;
    const [date, ...time] = formatCapturedAt(capturedAt).split(/\s+/);
    return source === "capturedDate" ? date : time.join(" ") || undefined;
  }
  return undefined;
}

export function metadataOptionsForPhoto(photo?: PhotoAsset): MetadataOption[] {
  const common = metadataOptions.map(option => option.source === "custom" || isGraphicSource(option.source) || !photo
    ? option
    : { ...option, value: option.source === "signatureImage" ? (photo.profile?.signatureDataUrl ? "当前图片签名" : undefined) : metadataValue(photo, option.source) });
  if (!photo) return common;
  const raw = Object.keys(photo.metadata)
    .filter((source): source is `exif:${string}` => source.startsWith("exif:"))
    .sort((left, right) => left.localeCompare(right))
    .map(source => ({
      source,
      label: source.slice(5),
      sourceLabel: `EXIF ${source.slice(5)}`,
      value: photo.metadata[source],
    }));
  return [...common.slice(0, -1), ...raw, common[common.length - 1]!];
}

export function metadataOptionForSource(source: WatermarkLayer["source"]): MetadataOption {
  const known = metadataOptions.find(item => item.source === source);
  if (known) return known;
  const label = source.startsWith("exif:") ? source.slice(5) : source;
  return { source, label, sourceLabel: source.startsWith("exif:") ? `EXIF ${label}` : source };
}

function layer(
  id: string,
  name: string,
  source: WatermarkLayer["source"],
  x: number,
  y: number,
  options: Partial<WatermarkLayer> = {},
): WatermarkLayer {
  return {
    id,
    name,
    source,
    customValue: "",
    region: "bottom",
    x,
    y,
    fontFamily: "Space Mono, Noto Sans SC, monospace",
    fontSize: 22,
    fontWeight: 500,
    color: "#ffffff",
    opacity: 1,
    rotation: 0,
    visible: true,
    ...options,
  };
}

export function createDefaultDocument(): EditorDocument {
  const template = builtInTemplates().find((item) => item.id === builtInDefaultTemplateId());
  const layout = template?.layouts.landscape ?? template?.layouts.portrait;
  if (!layout) throw new Error("默认内置模板缺少可用布局");
  return cloneDocument(layout);
}

export function cloneDocument(document: EditorDocument): EditorDocument {
  return structuredClone(document);
}

export function templateLayoutFor(
  template: TemplateRecord,
  photo: PhotoAsset,
  orientation: "auto" | "landscape" | "portrait" = "auto",
) {
  const preferred = orientation === "auto" ? photoOrientation(photo) : orientation;
  return template.layouts[preferred] ?? template.layouts.landscape ?? template.layouts.portrait;
}

// A literal prefix such as "ISO " can remain after variable expansion even
// when the user hasn't entered any replacement text for the missing field.
export function usesFallback(layer: WatermarkLayer) {
  return layer.textOptions?.missing === "fallback" && !!layer.textOptions.fallback?.trim();
}

export function resolveLayerContent(layer: WatermarkLayer, photo: PhotoAsset) {
  if (layer.source === "brandMark") return {text:resolveBrand(layer,photo),issues:[] as string[],missing:[] as string[]};
  if (isGraphicSource(layer.source)) return { text: "", issues: [] as string[], missing: [] as string[] };
  const valueFor = (key: string) => {
    if (!metadataOptions.some(option => option.source === key && key !== "custom" && !isNonTextSource(key)) && !/^exif:[^{}|\r\n]{1,120}$/.test(key)) throw new Error(`未知文字参数：${key}`);
    const source=key as MetadataKey;
    return (isProfileSource(source)?undefined:photo.overrides?.[source]) ?? metadataValue(photo,source);
  };
  if(layer.source === "custom" && layer.textOptions?.variables) return expandTextPattern(layer.customValue,valueFor,layer.textOptions);
  const override = isProfileSource(layer.source) ? undefined : layer.source === "custom" ? undefined : photo.overrides?.[layer.source];
  const value = layer.source === "custom" ? layer.customValue : override ?? metadataValue(photo, layer.source);
  if (!value?.trim()) return {text:layer.textOptions?.missing==='fallback'?layer.textOptions.fallback??'':'',issues:layer.textOptions?.missing==='error'?[`缺少参数：${layer.name}`]:[],missing:[layer.source]};
  const text=layer.source === "capturedAt" ? formatCapturedAt(value) : value;
  return {text,issues:text.replace(/\r\n?/g,"\n").split("\n").length>40?["文字最多支持 40 行"]:[],missing:[] as string[]};
}

export function resolveLayerText(layer: WatermarkLayer, photo: PhotoAsset): string {
  return resolveLayerContent(layer,photo).text;
}

export function calculateGeometry(photo: PhotoAsset, document: EditorDocument): CanvasGeometry {
  const crop = cropPixels(photo);
  const ratio = crop.width / crop.height;
  const photoWidth = ratio >= 1 ? ratio * 1000 : 1000;
  const photoHeight = ratio >= 1 ? 1000 : 1000 / ratio;
  const horizontal = document.frame.paddingX * 10;
  const vertical = document.frame.paddingY * 10;
  const leftExtra = document.regions.left.enabled ? document.regions.left.extra * 10 : 0;
  const rightExtra = document.regions.right.enabled ? document.regions.right.extra * 10 : 0;
  const topExtra = document.regions.top.enabled ? document.regions.top.extra * 10 : 0;
  const bottomExtra = document.regions.bottom.enabled ? document.regions.bottom.extra * 10 : 0;
  const baseWidth = photoWidth + horizontal * 2 + leftExtra + rightExtra;
  const baseHeight = photoHeight + vertical * 2 + topExtra + bottomExtra;
  const target=document.frame.canvasRatio;
  const width=target?Math.max(baseWidth,baseHeight*target):baseWidth;
  const height=target?Math.max(baseHeight,baseWidth/target):baseHeight;
  const photoRect: Rect = {
    x: horizontal + leftExtra + (width-baseWidth)/2,
    y: vertical + topExtra + (height-baseHeight)/2,
    width: photoWidth,
    height: photoHeight,
  };
  const top: Rect = { x: 0, y: 0, width, height: photoRect.y };
  const bottomY = photoRect.y + photoRect.height;
  const bottom: Rect = { x: 0, y: bottomY, width, height: height - bottomY };
  const left: Rect = { x: 0, y: photoRect.y, width: photoRect.x, height: photoRect.height };
  const rightX = photoRect.x + photoRect.width;
  const right: Rect = { x: rightX, y: photoRect.y, width: width - rightX, height: photoRect.height };
  return {
    width,
    height,
    photo: photoRect,
    regions: {
      canvas: { x: 0, y: 0, width, height },
      top,
      bottom,
      left,
      right,
    },
  };
}

export function layerPosition(layer: WatermarkLayer, geometry: CanvasGeometry) {
  const bounds = geometry.regions[layer.region];
  return {
    x: bounds.x + bounds.width * layer.x,
    y: bounds.y + bounds.height * layer.y,
  };
}

export function nextLayer(source: WatermarkLayer["source"], index: number): WatermarkLayer {
  const option = metadataOptionForSource(source);
  const extras: Partial<WatermarkLayer> =
    source === "brandMark" ? {brandOptions:{width:12,maxHeight:6},fontFamily:"Outfit, Noto Sans SC, sans-serif",fontWeight:700,color:"#202020",textOptions:{maxWidth:15,minFontSize:8}} :
    source === "shape"
      ? { shapeOptions: defaultShapeOptions(), color: "#808080" }
      : source === "paletteStrip"
        ? { paletteOptions: defaultPaletteOptions(), color: "#FFFFFF" }
        : source === "vectorMark"
          ? { markOptions: defaultMarkOptions(), color: "#1F2024" }
          : {};
  return layer(`layer-${Date.now()}-${index}`, option?.label ?? "文字", source, 0.5, 0.5, extras);
}

export function createCaptionDraft(layer: WatermarkLayer, design: EditorDocument): WatermarkLayer {
  const region = (["bottom", "top"] as const).find(key => design.regions[key].enabled) ?? "canvas";
  const neighbors = design.layers.filter(item => item.visible && item.region === region);
  const text = neighbors.find(item => !isNonTextSource(item.source));
  const preferred = [0.12, 0.88, 0.5, 0.3, 0.7];
  const x = preferred.find(x => neighbors.every(item => Math.abs(item.x - x) > 0.1)) ?? 0.5;
  const rgb = design.frame.color.slice(1).match(/../g)?.map(value => parseInt(value, 16));
  const light = rgb && design.frame.type === "solid" && (rgb[0]*0.299 + rgb[1]*0.587 + rgb[2]*0.114 > 155);
  return { ...layer, region, x: neighbors.length ? x : 0.5, y: region === "canvas" ? 0.92 : 0.5,
    color: text?.color ?? (light ? "#202122" : "#FFFFFF") };
}
