import { formatCapturedAt, metadataOptionsForPhoto, type MetadataOption } from "./editor-model.ts";
import { isGraphicSource } from "./layer-graphics.ts";
import type { GraphicLayerSource, KnownMetadataKey, LayerSource, MetadataKey, PhotoAsset } from "./types";

export const parameterCategories = [
  { id: "common", label: "常用" },
  { id: "personal", label: "署名文字" },
  { id: "graphic", label: "装饰图形" },
  { id: "shooting", label: "拍摄参数" },
  { id: "equipment", label: "相机镜头" },
  { id: "photo", label: "照片信息" },
  { id: "exif", label: "其他 EXIF" },
] as const;
export type ParameterCategory = typeof parameterCategories[number]["id"];
type ParameterGroup = Exclude<ParameterCategory, "common">;
export type ParameterOption = MetadataOption & { category: ParameterGroup; status: string; preview: string };

const categoryBySource = {
  custom: "personal", profileName: "personal", profileCopyright: "personal", signatureImage: "personal",
  shape: "graphic", paletteStrip: "graphic", vectorMark: "graphic",
  brandMark:"equipment", camera: "equipment", make: "equipment", model: "equipment", lens: "equipment",
  focalLength: "shooting", aperture: "shooting", shutter: "shooting", iso: "shooting", capturedAt: "shooting",
  capturedDate: "shooting", capturedTime: "shooting", exposureBias: "shooting", whiteBalance: "shooting",
  meteringMode: "shooting", exposureProgram: "shooting", focalLength35mm: "shooting",
  artist: "photo", copyright: "photo", fileName: "photo", dimensions: "photo",
} satisfies Record<KnownMetadataKey | "custom" | GraphicLayerSource, ParameterGroup>;
export function isExifField(key: string): key is MetadataKey {
  const group = categoryBySource[key as keyof typeof categoryBySource];
  if (key === "brandMark") return false;
  return group === "equipment" || group === "shooting" || key === "artist" || key === "copyright" || key.startsWith("exif:");
}

const commonSources: LayerSource[] = ["custom", "profileName", "profileCopyright", "signatureImage", "brandMark", "shape", "paletteStrip", "vectorMark", "camera", "focalLength", "aperture", "shutter", "iso", "capturedDate"];
const aliases: Partial<Record<KnownMetadataKey | "custom" | GraphicLayerSource, string>> = {
  custom: "文字 文案 text custom",
  profileName: "个人署名 摄影师 姓名 名字 作者 photographer name author",
  profileCopyright: "个人署名 版权 著作权 copyright",
  brandMark: "自定义标识 品牌 设备 logo PNG SVG 自动匹配 工作室 头像",
  signatureImage: "个人署名 图片签名 图标 标志 徽标 logo png svg signature image",
  shape: "装饰 线条 分隔线 竖线 横线 色块 矩形 细框 边框 line divider rect frame shape",
  paletteStrip: "色卡 电影色卡 配色 主色 色带 调色盘 palette color strip film swatch",
  vectorMark: "徽标 图标 矢量 标志 光圈 胶片 取景框 印章 mark badge icon vector svg",
  camera: "相机 机身 camera", make: "厂商 品牌 brand", model: "型号 model", lens: "镜头 lens",
  focalLength: "焦距 focal", aperture: "光圈 aperture", shutter: "快门 shutter", iso: "感光度 iso",
  artist: "照片作者 artist", copyright: "照片版权 copyright", fileName: "文件名 filename", dimensions: "分辨率 尺寸 resolution size",
};

export function parameterOptions(photo?: PhotoAsset): ParameterOption[] {
  return metadataOptionsForPhoto(photo).map(option => {
    const { source } = option;
    const category = categoryBySource[source as keyof typeof categoryBySource] ?? "exif";
    const custom = source === "custom", personal = category === "personal" && !custom;
    const graphic = isGraphicSource(source);
    const override = custom || personal || graphic ? undefined : photo?.overrides?.[source];
    const raw = (override ?? option.value)?.trim();
    const value = option.source === "capturedAt" && raw ? formatCapturedAt(raw) : raw;
    const status = override !== undefined ? (value ? "手动" : "已清空") : (value ? "已读取" : "未读取");
    return { ...option, category, value,
      status: graphic ? "图形" : custom ? "手动" : personal ? (value ? "已设置" : "未设置") : status,
      preview: graphic
        ? (option.source === "shape" ? "分割线、色块或细线框" : option.source === "paletteStrip" ? "自动提取当前照片主色条" : "光圈 / 胶片 / 取景框等矢量标志")
        : custom ? "添加自己的文字" : value || (personal ? option.source === "signatureImage" ? "先导入图片签名" : "先在个人署名中设置" : "添加后可手动补充"),
    };
  });
}

const normalize = (text: string) => text.toLocaleLowerCase().replace(/[\s_-]+/gu, "");

export function filterParameterOptions(options: ParameterOption[], category: ParameterCategory, query: string): ParameterOption[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean).map(normalize);
  if (terms.length) return options.filter(option => {
    const categoryLabel = parameterCategories.find(item => item.id === option.category)?.label;
    const text = normalize(`${option.label} ${option.sourceLabel} ${option.value ?? ""} ${categoryLabel} ${aliases[option.source as keyof typeof aliases] ?? ""}`);
    return terms.every(term => text.includes(term));
  });
  if (category === "common" || category === "personal") {
    const choices = category === "common" ? options.filter(option => commonSources.includes(option.source)) : options.filter(option => option.category === category);
    return choices.sort((a, b) => commonSources.indexOf(a.source) - commonSources.indexOf(b.source));
  }
  return options.filter(option => option.category === category);
}
