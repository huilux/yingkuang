import { useEffect, useMemo, useRef, useState } from "react";
import type { CanvasGeometry, FrameSettings, PhotoAsset } from "./types";
import { bitmapCrop } from "./photo-crop";
import { rotatedPhotoBitmap } from "./photo-transform";
import { paintBlur } from "./preview-blur";

// A template already paints a small, accurate background before adding
// the picture and its lettering. Hand that layer to this photo's editor so
// switching to a blur does not show an unrelated solid border while decoding.
type Bitmap = HTMLImageElement | HTMLCanvasElement;
type Backdrops = Map<string, { source: string; bitmap: HTMLCanvasElement; full: boolean }>;
type Samples = { users: number; frames: Map<string, HTMLCanvasElement>; recent: Backdrops };
const samples = new WeakMap<PhotoAsset, Samples>();
function backdropKey(frame: FrameSettings, geometry: CanvasGeometry, photo?: PhotoAsset) {
  return JSON.stringify([
    frame,
    geometry.width,
    geometry.height,
    geometry.photo,
    photo?.crop,
    photo?.width,
    photo?.height,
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
  if (!bank || (frame.type === "solid" && !frame.shadow)) return;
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
  const cached = warmFrame && photoSource
    ? samples.get(photoSource)?.recent.get(backdropKey(frame, geometry, photoSource))
    : undefined;
  const background = cached?.source === source && (!oriented || cached.full) ? cached.bitmap : undefined;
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
  const input = frame.type === "blur" ? oriented : null;
  const needsDetail = !!input && full;
  const [image, setImage] = useState<HTMLCanvasElement | null>(null);
  const [error, setError] = useState(false);
  const local = useRef<Backdrops>(new Map());
  const recent = samples.get(photo)?.recent ?? local.current;
  useEffect(() => {
    const record = samples.get(photo) ?? { users: 0, frames: new Map<string, HTMLCanvasElement>(), recent };
    record.users++;
    samples.set(photo, record);
    return () => {
      if (!--record.users) samples.delete(photo);
    };
  }, [photo]);
  const solid = frame.type === "solid" && !frame.shadow;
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
  const cached = recent.get(key);
  const hit = cached?.source === source ? cached.bitmap : null;
  useEffect(() => {
    setError(false);
    if (plain || (hit && (!needsDetail || cached?.full))) return;
    if (frame.type === "blur" && !input) return;
    const controller = new AbortController();
    const timer = window.setTimeout(
      () => {
        void rasterize(
          source, frame, geometry, controller.signal, false,
          backdropSize(frame, geometry), photo, false, input ?? undefined,
        )
          .then((bitmap) => {
            if (!bitmap || controller.signal.aborted) return;
            recent.delete(key);
            recent.set(key, { source, bitmap, full: needsDetail });
            // The editor and proof can use the same two filtered backgrounds.
            while (recent.size > 2) recent.delete(recent.keys().next().value!);
            setImage(bitmap);
          })
          .catch(() => {
            if (!controller.signal.aborted) setError(true);
          });
      },
      image ? 60 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, source, plain, hit, recent, input, needsDetail, cached?.full]);
  return { image: plain ?? hit ?? sample ?? image, error };
}
