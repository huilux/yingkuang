import { pngDimensions, signatureDimensions } from "./personal-profile";

const images = new Map<string, Promise<HTMLImageElement>>();
export function loadSignatureImage(dataUrl: string): Promise<HTMLImageElement> {
  if (!signatureDimensions(dataUrl)) return Promise.reject(new Error("请选择有效的 PNG 签名"));
  let pending = images.get(dataUrl);
  if (!pending) {
    const image = new Image(); image.src = dataUrl;
    pending = image.decode().then(() => image);
    if (images.size >= 16) images.delete(images.keys().next().value!);
    images.set(dataUrl, pending);
    void pending.catch(() => images.delete(dataUrl));
  }
  return pending;
}

/** Re-encode local PNGs to strip metadata and bound storage/decoding costs. */
export async function importSignatureImage(file: File): Promise<string> {
  if (file.size > 8 * 1024 * 1024) throw new Error("签名 PNG 最多 8 MB");
  const size = pngDimensions(new Uint8Array(await file.slice(0,24).arrayBuffer()));
  if (!size || size.width * size.height > 16_000_000) throw new Error("请选择像素总数不超过 1600 万的 PNG 图片");
  const url = URL.createObjectURL(file), image = new Image();
  try {
    image.src = url; await image.decode();
    let edge = Math.min(2048, Math.max(size.width,size.height));
    const canvas = document.createElement("canvas");
    while (edge >= 128) {
      const scale = Math.min(1,edge / Math.max(size.width,size.height));
      canvas.width = Math.max(1,Math.round(size.width*scale));canvas.height = Math.max(1,Math.round(size.height*scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("无法处理签名图片");
      context.drawImage(image,0,0,canvas.width,canvas.height);
      const result = canvas.toDataURL("image/png");
      if (signatureDimensions(result)) return result;
      edge = Math.floor(edge*.75);
    }
    throw new Error("签名内容过于复杂，请先简化图片后导入");
  } finally { URL.revokeObjectURL(url); }
}
