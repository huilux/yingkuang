import { importSvg } from "./static-svg";
import { pngDimensions, signatureDimensions } from "./personal-profile";

const images = new Map<string, Promise<HTMLImageElement>>();
export function loadSignatureImage(dataUrl: string): Promise<HTMLImageElement> {
  if (!signatureDimensions(dataUrl)) return Promise.reject(new Error("请选择有效的 PNG 或 SVG 图片"));
  let pending = images.get(dataUrl);
  if (!pending) {
    const image = new Image();
    image.src = dataUrl;
    pending = image.decode().then(() => image);
    if (images.size >= 16) images.delete(images.keys().next().value!);
    images.set(dataUrl, pending);
    void pending.catch(() => images.delete(dataUrl));
  }
  return pending;
}

/** Re-encode local PNGs to strip metadata and bound storage/decoding costs. */
export async function importSignatureImage(file: File): Promise<string> {
  if (/\.svg$/i.test(file.name) || file.type === "image/svg+xml") {
    if (file.size > 255000) throw Error("SVG 最多 255 KB，请简化路径");
    const url = importSvg(await file.text());
    await loadSignatureImage(url);
    return url;
  }
  if (file.size > 8 * 1024 * 1024) throw new Error("签名 PNG 最多 8 MB");
  const size = pngDimensions(new Uint8Array(await file.slice(0, 24).arrayBuffer()));
  if (!size || size.width * size.height > 16_000_000)
    throw new Error("请选择像素总数不超过 1600 万的 PNG 图片");
  const url = URL.createObjectURL(file),
    image = new Image();
  try {
    image.src = url;
    await image.decode();
    let edge = Math.min(2048, Math.max(size.width, size.height));
    const canvas = document.createElement("canvas");
    do {
      const scale = Math.min(1, edge / Math.max(size.width, size.height));
      canvas.width = Math.max(1, Math.round(size.width * scale));
      canvas.height = Math.max(1, Math.round(size.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("无法处理签名图片");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const result = canvas.toDataURL("image/png");
      if (signatureDimensions(result)) return result;
      edge = Math.floor(edge * 0.75);
    } while (edge >= 128);
    throw new Error("图片内容过于复杂，请先简化图片后导入");
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Preview effects are isolated from the photo canvas. Export redraws the same
// source at the actual output size rather than using this preview buffer.
export async function loadMarkPreview(source: string, tint?: string, round = false) {
  const image = await loadSignatureImage(source);
  if (!tint && !round) return image;
  const size = signatureDimensions(source)!;
  const surface = document.createElement("canvas");
  const aspect = round ? 1 : size.width / size.height;
  surface.width = Math.max(1, Math.round(1024 * Math.min(1, aspect)));
  surface.height = Math.max(1, Math.round(1024 * Math.min(1, 1 / aspect)));
  const ctx = surface.getContext("2d")!;
  if (round) {
    ctx.beginPath();
    ctx.arc(512, 512, 512, 0, 2 * Math.PI);
    ctx.clip();
  }
  const scale = Math.max(surface.width / size.width, surface.height / size.height);
  const w = size.width * scale,
    h = size.height * scale;
  ctx.drawImage(image, (surface.width - w) / 2, (surface.height - h) / 2, w, h);
  if (tint) {
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, surface.width, surface.height);
  }
  return surface;
}
