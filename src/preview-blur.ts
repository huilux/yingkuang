import { blurFrame, type FrameBlur } from "./frame-blur";
import type { Rect } from "./types";

let worker: Worker | undefined;
let retryAfter = 0;
let queue = Promise.resolve();

// One worker bounds scratch memory. Keep pending work on this side so
// navigating away can discard it before reading pixels or starting a blur.
async function filter(input: FrameBlur, signal: AbortSignal) {
  if (performance.now() >= retryAfter) {
    const previouslyWorked = !!worker;
    try {
      worker ??= new Worker(new URL("./frame-blur.worker.ts", import.meta.url), { type: "module" });
      const active = worker;
      return await new Promise<Uint8ClampedArray<ArrayBuffer>>((resolve, reject) => {
        active.onmessage = event => resolve(event.data);
        active.onerror = active.onmessageerror = reject;
        active.postMessage(input);
      });
    } catch {
      // Some desktop WebViews cannot start workers from the app protocol.
      // The original pixels remain available for the identical local path.
      worker?.terminate();
      worker = undefined;
      if (signal.aborted) return;
      // Back off on unsupported platforms without permanently disabling
      // background processing after one transient startup failure.
      if (!previouslyWorked) retryAfter = performance.now() + 30_000;
    }
  }
  return blurFrame(input);
}

export function paintBlur(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement | HTMLCanvasElement,
  crop: Rect,
  sigma: number,
  brightness: number,
  color: string,
  signal: AbortSignal,
) {
  const task = queue.then(async () => {
    if (signal.aborted) return;
    const { width, height } = canvas;
    const short = Math.min(width, height);
    const margin = Math.ceil(Math.min(short * 0.25, Math.max(short * 0.08, 3 * sigma)));
    const w = width + margin * 2, h = height + margin * 2;
    const buffer = document.createElement("canvas");
    buffer.width = w;
    buffer.height = h;
    const ctx = buffer.getContext("2d");
    if (!ctx) throw new Error("无法生成模糊相框");
    // Center-fill the overscanned frame before linearizing, as in export.
    const scale = Math.max(w / crop.width, h / crop.height);
    const dw = Math.ceil(crop.width * scale), dh = Math.ceil(crop.height * scale);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      image, crop.x, crop.y, crop.width, crop.height,
      -Math.floor((dw - w) / 2), -Math.floor((dh - h) / 2), dw, dh,
    );
    const source = ctx.getImageData(0, 0, w, h);
    const pixels = await filter({ source, margin, sigma, brightness, color }, signal);
    if (!pixels || signal.aborted) return;
    const out = canvas.getContext("2d");
    if (!out) throw new Error("无法绘制模糊相框");
    out.putImageData(new ImageData(pixels, width, height), 0, 0);
  });
  queue = task.catch(() => {});
  return task;
}
