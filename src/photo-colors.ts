import { bitmapCrop } from "./photo-crop.ts";
import { rotatedPhotoBitmap } from "./photo-transform.ts";
import type { PhotoAsset } from "./types";

export function hexColor(value:string):string|null {
  const text=value.trim().replace(/^#/,"");
  if(!/^(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(text))return null;
  return `#${(text.length===3?[...text].map(char=>char+char).join(""):text).toUpperCase()}`;
}

/** Frequent colours, with nearby shades merged so one sky does not fill every swatch. */
export function photoPalette(pixels:Uint8ClampedArray, count = 5):string[] {
  const target = Math.max(1, Math.min(8, Math.round(count)));
  const buckets=new Map<number,{count:number;r:number;g:number;b:number}>();
  for(let i=0;i+3<pixels.length;i+=4){
    if(pixels[i+3]<128)continue;
    const r=pixels[i],g=pixels[i+1],b=pixels[i+2],key=(r>>5)*64+(g>>5)*8+(b>>5);
    const bucket=buckets.get(key)??{count:0,r:0,g:0,b:0};bucket.count++;bucket.r+=r;bucket.g+=g;bucket.b+=b;buckets.set(key,bucket);
  }
  const sorted=[...buckets.entries()].sort((a,b)=>b[1].count-a[1].count||a[0]-b[0]).map(([,bucket])=>bucket);
  const colors:number[][]=[];
  for (const minDist of [48, 24, 0]) {
    const threshold = minDist * minDist;
    for(const bucket of sorted){
      const color=[bucket.r,bucket.g,bucket.b].map(value=>Math.round(value/bucket.count));
      if(colors.every(other=>color.reduce((sum,value,i)=>sum+(value-other[i])**2,0)>=threshold)){
        if (minDist === 0 && colors.some(other => other[0]===color[0] && other[1]===color[1] && other[2]===color[2])) continue;
        colors.push(color);
      }
      if(colors.length===target)break;
    }
    if(colors.length===target)break;
  }
  return colors.map(color=>`#${color.map(value=>value.toString(16).padStart(2,"0")).join("").toUpperCase()}`);
}

export type AdaptiveFrameSwatch = {
  id: string;
  label: string;
  color: string;
};

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === rn ? (gn - bn) / d + (gn < bn ? 6 : 0)
    : max === gn ? (bn - rn) / d + 2
    : (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const hue2rgb = (p: number, q: number, t: number) => {
    const tt = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  let r: number, g: number, b: number;
  if (s <= 0) {
    r = g = b = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  return `#${[r, g, b].map((c) => Math.round(Math.max(0, Math.min(255, c * 255))).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

function parseHexHsl(hex: string): [number, number, number] | null {
  const clean = hexColor(hex);
  if (!clean) return null;
  return rgbToHsl(
    parseInt(clean.slice(1, 3), 16),
    parseInt(clean.slice(3, 5), 16),
    parseInt(clean.slice(5, 7), 16),
  );
}

/** Generate 4 photo-harmonized low-saturation museum/Morandi matte frame colors. */
export function adaptiveFrameSwatches(palette: readonly string[]): AdaptiveFrameSwatch[] {
  const parsed = palette.map(parseHexHsl).filter((item): item is [number, number, number] => !!item);
  if (!parsed.length) return [];
  const primary = parsed[0];
  const secondary = parsed.find((item) => item[1] > 0.14) ?? parsed[1] ?? primary;
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
  const candidates: AdaptiveFrameSwatch[] = [
    { id: "paper", label: "纸白映色", color: hslToHex(primary[0], clamp(primary[1] * 0.22, 0.03, 0.13), 0.955) },
    { id: "morandi", label: "莫兰迪灰", color: hslToHex(secondary[0], clamp(secondary[1] * 0.28, 0.05, 0.20), 0.81) },
    { id: "slate", label: "雾影深灰", color: hslToHex(primary[0], clamp(primary[1] * 0.30, 0.05, 0.22), 0.21) },
    { id: "obsidian", label: "夜幕深底", color: hslToHex(primary[0], clamp(primary[1] * 0.32, 0.06, 0.25), 0.095) },
  ];
  const seen = new Set<string>();
  return candidates.filter((item) => {
    if (seen.has(item.color)) return false;
    seen.add(item.color);
    return true;
  });
}

type PalettePhoto = Pick<PhotoAsset, "thumbnailDataUrl" | "width" | "height" | "crop">;
// Keep the decoded palette only as long as its photo. Matching a thumbnail by
// its length and a few bytes can conflate unrelated images with the same header.
const photoPaletteCache = new WeakMap<PalettePhoto, {
  url: string;
  geometry: string;
  colors: Map<number, string[]>;
}>();

export async function extractPhotoPalette(
  photo: PalettePhoto,
  count = 5,
): Promise<string[]> {
  if (typeof document === "undefined" || !photo.thumbnailDataUrl) return [];
  const geometry = JSON.stringify([photo.width, photo.height, photo.crop]);
  let cache = photoPaletteCache.get(photo);
  if (!cache || cache.url !== photo.thumbnailDataUrl || cache.geometry !== geometry) {
    cache = { url: photo.thumbnailDataUrl, geometry, colors: new Map() };
    photoPaletteCache.set(photo, cache);
  }
  const cached = cache.colors.get(count);
  if (cached) return cached;
  try {
    const img = new Image();
    img.src = photo.thumbnailDataUrl;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return [];
    if (photo.crop && photo.width && photo.height) {
      const source = photo.crop.rotation
        ? rotatedPhotoBitmap(img, photo.width, photo.height, photo.crop.rotation)
        : img;
      const sourceW = source instanceof HTMLImageElement ? source.naturalWidth || photo.width : source.width;
      const sourceH = source instanceof HTMLImageElement ? source.naturalHeight || photo.height : source.height;
      const crop = bitmapCrop(photo, sourceW, sourceH);
      ctx.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, 64, 64);
    } else {
      ctx.drawImage(img, 0, 0, 64, 64);
    }
    const colors = photoPalette(ctx.getImageData(0, 0, 64, 64).data, count);
    cache.colors.set(count, colors);
    return colors;
  } catch {
    return [];
  }
}
