import { bitmapCrop } from "./photo-crop.ts";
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

const photoPaletteCache = new Map<string, string[]>();

export function extractPhotoPaletteFromCanvas(
  source: HTMLImageElement | HTMLCanvasElement,
  count = 5,
): string[] {
  if (typeof document === "undefined") return [];
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [];
  ctx.drawImage(source, 0, 0, 64, 64);
  return photoPalette(ctx.getImageData(0, 0, 64, 64).data, count);
}

export async function extractPhotoPalette(
  photo: Pick<PhotoAsset, "thumbnailDataUrl" | "width" | "height" | "crop">,
  count = 5,
): Promise<string[]> {
  if (typeof document === "undefined" || !photo.thumbnailDataUrl) return [];
  const key = `${photo.thumbnailDataUrl.slice(0, 48)}:${photo.thumbnailDataUrl.length}:${photo.thumbnailDataUrl.slice(-24)}:${JSON.stringify(photo.crop ?? null)}:${count}`;
  const cached = photoPaletteCache.get(key);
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
      const crop = bitmapCrop(photo, img.naturalWidth || photo.width, img.naturalHeight || photo.height);
      ctx.drawImage(img, crop.x, crop.y, crop.width, crop.height, 0, 0, 64, 64);
    } else {
      ctx.drawImage(img, 0, 0, 64, 64);
    }
    const colors = photoPalette(ctx.getImageData(0, 0, 64, 64).data, count);
    if (photoPaletteCache.size >= 64) photoPaletteCache.delete(photoPaletteCache.keys().next().value!);
    photoPaletteCache.set(key, colors);
    return colors;
  } catch {
    return [];
  }
}
