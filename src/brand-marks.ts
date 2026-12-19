import { svgPrefix } from "./static-svg.ts";
import type { FrameSettings, PhotoAsset, WatermarkLayer } from "./types";

export const variants = { standard: "默认", black: "黑色字标", white: "白色字标", color: "彩色标识" };
export type MarkVariant = keyof typeof variants;
export type BrandAsset = {
  id: string;
  name: string;
  match: string;
  variant: MarkVariant;
  dataUrl: string;
  preferred?: boolean;
};
export type BrandOptions = {
  mode?: "prefer" | "image" | "text";
  variant?: MarkVariant | "auto";
  ink?: "original" | "auto" | "text" | "custom";
  tint?: string;
  width?: number;
  maxHeight?: number;
  field?: "make" | "lens" | "studio" | "avatar";
  round?: boolean;
};
export function validBrandOptions(value: unknown): value is BrandOptions {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.entries(value).every(([key, option]) => {
    switch (key) {
      case "mode":
        return ["prefer", "image", "text"].includes(option);
      case "variant":
        return (
          option === "auto" ||
          (typeof option === "string" && Object.prototype.hasOwnProperty.call(variants, option))
        );
      case "ink":
        return ["original", "auto", "text", "custom"].includes(option);
      case "field":
        return ["make", "lens", "studio", "avatar"].includes(option);
      case "round":
        return typeof option === "boolean";
      case "tint":
        return typeof option === "string" && /^#[\da-f]{6}$/i.test(option);
      case "maxHeight":
      case "width":
        return Number.isFinite(option) && option >= 1 && option <= 100;
      default:
        return false;
    }
  });
}

const aliases = new Map([
  ["NIKON CORPORATION", "NIKON"],
  ["NIKON CORP.", "NIKON"],
  ["SONY CORPORATION", "SONY"],
  ["CANON INC.", "CANON"],
  ["FUJIFILM CORPORATION", "FUJIFILM"],
  ["LUMIX", "PANASONIC"],
  ["OLYMPUS CORPORATION", "OLYMPUS"],
  ["LEICA CAMERA AG", "LEICA"],
  ["APPLE INC.", "APPLE"],
]);
function key(raw: string) {
  const value = raw.trim().replace(/\s+/g, " ").toUpperCase();
  return aliases.get(value) ?? value;
}
export function suggestMark(fileName: string) {
  const name = fileName.replace(/\.(png|svg)$/i, "").slice(0, 120);
  const suffix = name.match(/[-_ .](black|white|color|黑色|白色|彩色)$/i);
  const variant =
    ({ 黑色: "black", 白色: "white", 彩色: "color" } as Record<string, string>)[suffix?.[1] ?? ""] ??
    suffix?.[1]?.toLowerCase() ??
    "standard";
  return { name, match: key(name.slice(0, suffix?.index)).slice(0, 80), variant: variant as MarkVariant };
}

export function resolveBrand(layer: Pick<WatermarkLayer, "brandOptions" | "color">, photo: PhotoAsset) {
  const opts = layer.brandOptions ?? {};
  const field = opts.field ?? "make";
  const make =
    field === "studio"
      ? "工作室"
      : field === "avatar"
        ? "头像"
        : field === "lens"
          ? (photo.overrides?.["exif:LensMake"] ?? photo.metadata["exif:LensMake"] ?? "")
          : (photo.overrides?.make ?? photo.metadata.make ?? "");
  const match = key(make);
  const model = photo.overrides?.model ?? photo.metadata.model ?? "";
  const fallback =
    field === "studio" || field === "avatar"
      ? ""
      : match === "PANASONIC" && (/^(?:DC-|DMC-|LUMIX\b)/i.test(model) || /^LUMIX$/i.test(make.trim()))
        ? "LUMIX"
        : match === "VIVO"
          ? "vivo"
          : match;
  if (!match || opts.mode === "text") return fallback;
  const requested =
    opts.variant && opts.variant !== "auto" ? opts.variant : light(layer.color) ? "white" : "black";
  const score = (asset: BrandAsset) =>
    (asset.variant === requested
      ? 12
      : asset.variant === "standard"
        ? 8
        : asset.variant === "color"
          ? 4
          : 0) +
    (asset.preferred ? 2 : 0) +
    (asset.dataUrl.startsWith(svgPrefix) ? 1 : 0);
  let best: BrandAsset | undefined;
  for (const asset of photo.profile?.marks ?? []) {
    if (!asset.match.split(/[,，]/).some((raw) => key(raw) === match)) continue;
    if (!best || score(asset) > score(best)) best = asset;
  }
  return best?.dataUrl ?? (opts.mode === "image" ? "" : fallback);
}
function light(color: string) {
  const rgb = parseInt(color.slice(1), 16);
  return (rgb >> 16) * 0.299 + ((rgb >> 8) & 255) * 0.587 + (rgb & 255) * 0.114 > 145;
}
export function markTint(layer: WatermarkLayer, frame: FrameSettings) {
  if (layer.source !== "brandMark") return;
  const opts = layer.brandOptions;
  if (opts?.ink === "custom") return opts.tint ?? layer.color;
  if (opts?.ink === "text") return layer.color;
  if (opts?.ink === "auto") {
    const isLight =
      layer.region === "canvas"
        ? !light(layer.color)
        : frame.type === "solid"
          ? light(frame.color)
          : frame.brightness > 100;
    return isLight ? "#161616" : "#ffffff";
  }
}
export const isBrandImage = (source: string | undefined, text: string) =>
  source === "brandMark" && text.startsWith("data:image/");
export function markSize(opts: BrandOptions | undefined, size: { width: number; height: number }) {
  const ratio = opts?.round ? 1 : size.width / size.height;
  const width = Math.min((opts?.width ?? 12) * 10, (opts?.maxHeight ?? 100) * 10 * ratio);
  return { width, height: width / ratio };
}
