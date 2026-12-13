import { metadataOptionsForPhoto, type MetadataOption } from "./editor-model.ts";
import type { KnownMetadataKey, LayerSource, PhotoAsset } from "./types";

export const parameterCategories = [
  { id: "common", label: "常用" },
  { id: "personal", label: "署名文字" },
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
  camera: "equipment", make: "equipment", model: "equipment", lens: "equipment",
  focalLength: "shooting", aperture: "shooting", shutter: "shooting", iso: "shooting", capturedAt: "shooting",
  capturedDate: "shooting", capturedTime: "shooting", exposureBias: "shooting", whiteBalance: "shooting",
  meteringMode: "shooting", exposureProgram: "shooting", focalLength35mm: "shooting",
  artist: "photo", copyright: "photo", fileName: "photo", dimensions: "photo",
} satisfies Record<KnownMetadataKey | "custom", ParameterGroup>;
const commonSources: LayerSource[] = ["custom", "profileName", "profileCopyright", "signatureImage", "camera", "focalLength", "aperture", "shutter", "iso", "capturedDate"];
const aliases: Partial<Record<KnownMetadataKey | "custom", string>> = {
  custom: "文字 文案 text custom",
  profileName: "个人署名 摄影师 姓名 名字 作者 photographer name author",
  profileCopyright: "个人署名 版权 著作权 copyright",
  signatureImage: "个人署名 图片签名 图标 标志 徽标 logo png signature image",
  camera: "相机 机身 camera", make: "厂商 品牌 brand", model: "型号 model", lens: "镜头 lens",
  focalLength: "焦距 focal", aperture: "光圈 aperture", shutter: "快门 shutter", iso: "感光度 iso",
  artist: "照片作者 artist", copyright: "照片版权 copyright", fileName: "文件名 filename", dimensions: "分辨率 尺寸 resolution size",
};

export function parameterOptions(photo?: PhotoAsset): ParameterOption[] {
  return metadataOptionsForPhoto(photo).map(option => {
    const category = categoryBySource[option.source as keyof typeof categoryBySource] ?? "exif";
    const value = option.value?.trim();
    const custom = option.source === "custom", personal = category === "personal" && !custom;
    return { ...option, category,
      status: custom ? "手动" : personal ? (value ? "已设置" : "未设置") : value ? "已读取" : "未读取",
      preview: custom ? "添加自己的文字" : value || (personal ? option.source === "signatureImage" ? "先导入 PNG 签名" : "先在个人署名中设置" : "添加后可手动补充"),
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
