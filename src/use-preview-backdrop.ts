import { useEffect, useMemo, useRef, useState } from "react";
import type { CanvasGeometry, FrameSettings, PhotoAsset } from "./types";
import { bitmapCrop } from "./photo-crop";
import { rotatedPhotoBitmap } from "./photo-transform";
import { paintBlur } from "./preview-blur";
import { photoKey } from "./use-editor-photo";

// A template already paints a small, accurate background before adding
// the picture and its lettering. Hand that layer to this photo's editor so
// switching to a blur does not show an unrelated solid border while decoding.
type Bitmap = HTMLImageElement | HTMLCanvasElement;
type Backdrop = { identity: string; bitmap: HTMLCanvasElement; full: boolean };
type Backdrops = Map<string, Backdrop>;
type PendingBackdrop = {
  users: number;
  controller: AbortController;
  result: Promise<Backdrop | null>;
};
type Samples = {
  users: number;
  frames: Map<string, HTMLCanvasElement>;
  recent: Backdrops;
  pending: Map<string, PendingBackdrop>;
};
const samples = new WeakMap<PhotoAsset, Samples>();

// Equal thumbnails do not imply equal originals (e.g. two PNGs with
// different alpha). Match both the source revision and the foreground tier.
function cachedBackdrop(entry: Backdrop | undefined, identity: string, full: boolean) {
  return entry?.identity === identity && entry.full === full ? entry : undefined;
}

function acquireBackdrop(
  bank: Samples,
  key: string,
  render: (signal: AbortSignal) => Promise<Backdrop | null>,
) {
  let task = bank.pending.get(key);
  if (!task) {
    const controller = new AbortController();
    const result = render(controller.signal).finally(() => {
      if (!controller.signal.aborted) bank.pending.delete(key);
    });
    task = { users: 0, controller, result };
    bank.pending.set(key, task);
  }
  task.users++;
  return {
    result: task.result,
    release() {
      // Closing the proof must not abort the editor's copy of the same job.
      if (--task.users === 0 && bank.pending.get(key) === task) {
        bank.pending.delete(key);
        task.controller.abort();
      }
    },
  };
}

function backdropKey(frame: FrameSettings, geometry: CanvasGeometry, photo: PhotoAsset) {
  return JSON.stringify([
    frame,
    geometry.width,
    geometry.height,
    geometry.photo,
    photo.crop,
    photo.width,
    photo.height,
  ]);
}

// Only the soft background is rendered here. The editor draws the sharp
// photograph, border and lettering separately. Aim for three samples per
// blur sigma while bounding the working bitmap independently of the source.
function backdropSize(frame: FrameSettings, geometry: CanvasGeometry) {
  const sigma = Math.min(
    frame.type === "blur" ? frame.blur : Infinity,
    frame.shadow ? frame.shadow * 0.42 : Infinity,
  );
  const edge = Math.max(geometry.width, geometry.height);
  return Math.max(384, Math.min(720, Math.ceil(3 * edge / Math.max(1, sigma))));
}
function warmBackdrop(
  photo: PhotoAsset,
  frame: FrameSettings,
  geometry: CanvasGeometry,
  canvas: HTMLCanvasElement,
) {
  const bank = samples.get(photo)?.frames;
  if (!bank || (frame.type === "solid" && !frame.shadow && !frame.mountWidth)) return;
  const key = backdropKey(frame, geometry, photo);
  if (bank.has(key)) return;
  const copy = document.createElement("canvas");
  copy.width = canvas.width;
  copy.height = canvas.height;
  const ctx = copy.getContext("2d");
  if (!ctx) return;
  ctx.drawImage(canvas, 0, 0);
  if (bank.size >= 4) bank.delete(bank.keys().next().value!);
  bank.set(key, copy);
}

export async function rasterize(
  source: string,
  frame: FrameSettings,
  geometry: CanvasGeometry,
  signal: AbortSignal,
  includePhoto = true,
  maxDimension = 1600,
  photoSource?: PhotoAsset,
  warmFrame = false,
  oriented?: Bitmap,
) {
  if (signal.aborted) return null;
  const background = warmFrame && photoSource
    ? cachedBackdrop(
        samples.get(photoSource)?.recent.get(backdropKey(frame, geometry, photoSource)),
        photoKey(photoSource), frame.type === "blur" && !!oriented,
      )?.bitmap
    : undefined;
  const needsBlur = !background && frame.type === "blur";
  let photograph = oriented;
  if (!photograph && (needsBlur || includePhoto)) {
    const original = new Image();
    original.src = source;
    await original.decode();
    if (signal.aborted) return null;
    photograph = photoSource?.crop
      ? rotatedPhotoBitmap(original, photoSource.width, photoSource.height, photoSource.crop.rotation)
      : original;
  }
  // The backdrop and foreground read exactly the same region, even after
  // a quarter turn. No extra full-size canvas or cropped PNG is needed.
  const crop = photograph && (photoSource
    ? bitmapCrop(photoSource, photograph.width, photograph.height)
    : { x: 0, y: 0, width: photograph.width, height: photograph.height });
  const { width, height, photo } = geometry;
  const scale = Math.min(1, maxDimension / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("无法生成相框预览");
  if (frame.type === "solid") {
    context.fillStyle = frame.color;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  if (background) {
    context.drawImage(background, 0, 0, canvas.width, canvas.height);
  } else if (needsBlur || frame.shadow) {
    const limit = warmFrame ? backdropSize(frame, geometry) : maxDimension;
    const buffer = limit < maxDimension ? document.createElement("canvas") : canvas;
    if (buffer !== canvas) {
      buffer.width = Math.max(1, Math.round(width * limit / Math.max(width, height)));
      buffer.height = Math.max(1, Math.round(height * limit / Math.max(width, height)));
    }
    if (needsBlur && photograph && crop) {
      const sigma = frame.blur * Math.max(buffer.width, buffer.height) / Math.max(width, height);
      await paintBlur(buffer, photograph, crop, sigma, frame.brightness, frame.color, signal);
    }
    if (frame.shadow && !signal.aborted) await drawShadow(buffer, frame, geometry, signal);
    if (signal.aborted) return null;
    if (buffer !== canvas) context.drawImage(buffer, 0, 0, canvas.width, canvas.height);
  }
  if (!background && frame.mountWidth) {
    // A recessed mat follows the photo regardless of aspect ratio.
    const w = frame.mountWidth, padX = frame.paddingX * 5.5, padY = frame.paddingY * 6;
    if (Math.min(padX,padY)>w) {
      context.save();
      context.scale(canvas.width/width,canvas.height/height);
      const ring=(offset:number,weight:number,alpha:number)=>{
        context.strokeStyle=`rgba(24,24,24,${alpha})`;
        context.lineWidth=weight;
        context.strokeRect(photo.x-padX+offset,photo.y-padY+offset,photo.width+2*(padX-offset),photo.height+2*(padY-offset));
      };
      for(let i=0;i<16;i++)ring(w+i*2+1,2,.34*(1-i/16)**2);
      ring(w/2,w,1);
      const bottom = photo.y+photo.height+padY;
      const fade = context.createLinearGradient(0,bottom,0,bottom+120);
      fade.addColorStop(0,"rgba(24,24,24,.08)");
      fade.addColorStop(1,"rgba(24,24,24,0)");
      context.fillStyle=fade;
      context.fillRect(photo.x-padX,bottom,photo.width+2*padX,120);
      context.restore();
    }
  }
  if (!background && warmFrame && photoSource && maxDimension >= 280 && maxDimension <= 560)
    warmBackdrop(photoSource, frame, geometry, canvas);
  if (includePhoto && photograph && crop) {
    context.save();
    context.scale(canvas.width / width, canvas.height / height);
    const photoRadius = Math.min(frame.radius * 2, photo.width / 2, photo.height / 2);
    context.beginPath();
    context.roundRect(
      photo.x,
      photo.y,
      photo.width,
      photo.height,
      photoRadius,
    );
    context.clip();
    context.imageSmoothingQuality = "high";
    context.drawImage(photograph, crop.x, crop.y, crop.width, crop.height, photo.x, photo.y, photo.width, photo.height);
    const borderWidth = frame.photoBorderWidth ?? 0;
    if (borderWidth > 0) {
      const bw = Math.min(borderWidth, photo.width / 2, photo.height / 2);
      context.strokeStyle = frame.photoBorderColor || "#FFFFFF";
      context.lineWidth = bw;
      context.beginPath();
      context.roundRect(
        photo.x + bw / 2,
        photo.y + bw / 2,
        Math.max(0, photo.width - bw),
        Math.max(0, photo.height - bw),
        Math.max(0, photoRadius - bw / 2),
      );
      context.stroke();
    }
    context.restore();
  }
  return canvas;
}

async function drawShadow(
  canvas: HTMLCanvasElement,
  frame: FrameSettings,
  { width, height, photo }: CanvasGeometry,
  signal: AbortSignal,
) {
  // Only the alpha mask goes through SVG. Colour filtering in WebKit
  // quantizes linear RGB values before they are converted back to sRGB.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <filter id="shadow-only" color-interpolation-filters="sRGB" x="${photo.x - frame.shadow * 1.68}" y="${photo.y - frame.shadow * 1.68}" width="${photo.width + frame.shadow * 3.36}" height="${photo.height + frame.shadow * 3.64}" filterUnits="userSpaceOnUse"><feGaussianBlur in="SourceAlpha" stdDeviation="${frame.shadow * 0.42}"/><feOffset dy="${frame.shadow * 0.28}" result="offset"/><feFlood flood-color="#070909" flood-opacity="${Math.min(0.9, frame.shadow / 100)}"/><feComposite in2="offset" operator="in"/></filter>
    </defs>
    <rect x="${photo.x}" y="${photo.y}" width="${photo.width}" height="${photo.height}" rx="${frame.radius * 2}" filter="url(#shadow-only)"/>
  </svg>`;
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    const loaded = new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("无法载入相框预览"));
    });
    image.src = url;
    await loaded;
    await image.decode();
    if (signal.aborted) return;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("无法生成相框预览");
    context.drawImage(image, 0, 0);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function usePreviewBackdrop(
  photo: PhotoAsset,
  frame: FrameSettings,
  geometry: CanvasGeometry,
  oriented: Bitmap | null,
  full: boolean,
) {
  const source = photo.thumbnailDataUrl;
  const identity = photoKey(photo);
  const input = frame.type === "blur" ? oriented : null;
  const needsDetail = !!input && full;
  const [last, setLast] = useState<Backdrop>();
  const image = last?.identity === identity ? last.bitmap : null;
  const [error, setError] = useState(false);
  const local = useRef<Backdrops>(new Map());
  const recent = samples.get(photo)?.recent ?? local.current;
  useEffect(() => {
    const record = samples.get(photo) ?? { users: 0, frames: new Map(), recent, pending: new Map() };
    record.users++;
    samples.set(photo, record);
    return () => {
      if (!--record.users) samples.delete(photo);
    };
  }, [photo]);
  const solid = frame.type === "solid" && !frame.shadow && !frame.mountWidth;
  // Switching away from a blur used to stretch the previous backdrop below
  // the new photo for a few frames. A flat colour never needs an SVG decode.
  const color = solid ? frame.color : null;
  const plain = useMemo(() => {
    if (!color) return null;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    return canvas;
  }, [color]);
  const key = backdropKey(frame, geometry, photo);
  const sample = samples.get(photo)?.frames.get(key);
  const hit = cachedBackdrop(recent.get(key), identity, needsDetail)?.bitmap;
  useEffect(() => {
    setError(false);
    if (plain || hit) return;
    if (frame.type === "blur" && !input) return;
    const bank = samples.get(photo)!;
    const taskKey = needsDetail ? "full:" + key : key;
    let release: (() => void) | undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      // A second view can mount or finish during the slider debounce.
      const ready = cachedBackdrop(bank.recent.get(key), identity, needsDetail);
      if (ready) {
        setLast(ready);
        return;
      }
      const task = acquireBackdrop(bank, taskKey, async signal => {
        const bitmap = await rasterize(
          source, frame, geometry, signal, false, backdropSize(frame, geometry), photo, false, input ?? undefined,
        );
        if (!bitmap || signal.aborted) return null;
        const entry = { identity, bitmap, full: needsDetail };
        bank.recent.delete(key);
        bank.recent.set(key, entry);
        while (bank.recent.size > 2) bank.recent.delete(bank.recent.keys().next().value!);
        return entry;
      });
      release = task.release;
      task.result.then(entry => {
        if (!cancelled && entry) setLast(entry);
      }, () => {
        if (!cancelled) setError(true);
      });
    }, image ? 60 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      release?.();
    };
  }, [key, identity, source, photo, plain, hit, input, needsDetail]);
  return { image: plain ?? hit ?? sample ?? image, error };
}
