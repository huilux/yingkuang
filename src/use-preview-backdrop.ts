import { useEffect, useMemo, useRef, useState } from "react";
import type { CanvasGeometry, FrameSettings, PhotoAsset } from "./types";
import { bitmapCrop } from "./photo-crop";
import { rotatedPhotoBitmap } from "./photo-transform";

const escapeXml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[char]!,
  );

async function embeddedSource(source: string, signal: AbortSignal): Promise<string> {
  if (source.startsWith("data:")) return source;
  const response = await fetch(source, { signal });
  if (!response.ok) throw new Error("无法读取预览图片");
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

// A template already paints a small, accurate background before adding
// the picture and its lettering. Hand that layer to this photo's editor so
// switching to a blur does not show an unrelated solid border while decoding.
type Samples = { users: number; frames: Map<string, HTMLCanvasElement> };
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
  detail?: HTMLImageElement | HTMLCanvasElement,
) {
  let embedded = await embeddedSource(source, signal);
  let photograph: HTMLImageElement | HTMLCanvasElement | undefined;
  if (signal.aborted) return null;
  if (photoSource?.crop) {
    const original = new Image();
    original.src = embedded;
    await original.decode();
    if (signal.aborted) return null;
    const rotated = rotatedPhotoBitmap(
      original,
      photoSource.width,
      photoSource.height,
      photoSource.crop.rotation,
    );
    const crop = bitmapCrop(photoSource, rotated.width, rotated.height);
    const cropped = document.createElement("canvas");
    cropped.width = Math.max(1, Math.round(crop.width));
    cropped.height = Math.max(1, Math.round(crop.height));
    const context = cropped.getContext("2d");
    if (!context) throw new Error("无法生成裁切预览");
    context.drawImage(rotated, crop.x, crop.y, crop.width, crop.height, 0, 0, cropped.width, cropped.height);
    embedded = cropped.toDataURL("image/png");
    photograph = cropped;
  }
  if (includePhoto && !photograph && !detail) {
    photograph = new Image();
    photograph.src = embedded;
    await photograph.decode();
  }
  const href = escapeXml(embedded);
  if (signal.aborted) return null;
  const { width, height, photo } = geometry;
  const scale = Math.min(1, maxDimension / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const overscan = Math.min(
    Math.min(width, height) * 0.25,
    Math.max(Math.min(width, height) * 0.08, frame.blur * 3),
  );
  // SVG filters are used only for bounded, offscreen rasterization. WebKitGTK
  // lacks Canvas2D.filter. Keep the resulting canvas: no PNG encode/decode loop.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <filter color-interpolation-filters="linearRGB" id="blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${frame.blur}"/><feComponentTransfer>${["R", "G", "B"].map((channel) => `<feFunc${channel} type="linear" slope="${frame.brightness / 100}"/>`).join("")}</feComponentTransfer></filter>
      <filter id="shadow-only" color-interpolation-filters="sRGB" x="${photo.x - frame.shadow * 1.68}" y="${photo.y - frame.shadow * 1.68}" width="${photo.width + frame.shadow * 3.36}" height="${photo.height + frame.shadow * 3.64}" filterUnits="userSpaceOnUse"><feGaussianBlur in="SourceAlpha" stdDeviation="${frame.shadow * 0.42}"/><feOffset dy="${frame.shadow * 0.28}" result="offset"/><feFlood flood-color="#070909" flood-opacity="${Math.min(0.9, frame.shadow / 100)}"/><feComposite in2="offset" operator="in"/></filter>
    </defs>
    <rect width="${width}" height="${height}" fill="${escapeXml(frame.color)}"/>
    ${frame.type === "blur" ? `<image href="${href}" x="${-overscan}" y="${-overscan}" width="${width + 2 * overscan}" height="${height + 2 * overscan}" preserveAspectRatio="xMidYMid slice" filter="url(#blur)"/><rect width="${width}" height="${height}" fill="#101312" opacity="0.08"/>` : ""}
    ${frame.shadow ? `<rect x="${photo.x}" y="${photo.y}" width="${photo.width}" height="${photo.height}" rx="${frame.radius * 2}" filter="url(#shadow-only)"/>` : ""}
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
    if (signal.aborted) return null;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("无法生成相框预览");
    context.drawImage(image, 0, 0);
    if (warmFrame && photoSource && maxDimension >= 280 && maxDimension <= 560)
      warmBackdrop(photoSource, frame, geometry, canvas);
    // SVG image decoding in WebKit does not reliably make embedded JPEG pixels
    // available for concurrent snapshots. Composite the decoded photo directly.
    if (includePhoto && (detail || photograph)) {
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
      // Keep blur generation on the small image. Composite the sharp image
      // directly into the frame, with the same crop and rotation as the editor.
      if (detail && photoSource) {
        const bitmap = rotatedPhotoBitmap(detail, photoSource.width, photoSource.height, photoSource.crop?.rotation);
        const crop = bitmapCrop(photoSource, bitmap.width, bitmap.height);
        context.drawImage(bitmap, crop.x, crop.y, crop.width, crop.height, photo.x, photo.y, photo.width, photo.height);
      } else if (photograph) {
        context.drawImage(photograph, photo.x, photo.y, photo.width, photo.height);
      }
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
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function usePreviewBackdrop(
  source: string,
  frame: FrameSettings,
  geometry: CanvasGeometry,
  photo?: PhotoAsset,
) {
  const [image, setImage] = useState<HTMLCanvasElement | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!photo) return;
    const record = samples.get(photo) ?? { users: 0, frames: new Map<string, HTMLCanvasElement>() };
    record.users++;
    samples.set(photo, record);
    return () => {
      if (!--record.users) samples.delete(photo);
    };
  }, [photo]);
  const recent = useRef(new Map<string, { source: string; bitmap: HTMLCanvasElement }>());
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
  const sample = photo ? samples.get(photo)?.frames.get(key) : undefined;
  const cached = recent.current.get(key);
  const hit = cached?.source === source ? cached.bitmap : null;
  useEffect(() => {
    setError(false);
    if (plain || hit) return;
    const controller = new AbortController();
    const timer = window.setTimeout(
      () => {
        void rasterize(source, frame, geometry, controller.signal, false, 1600, photo)
          .then((bitmap) => {
            if (!bitmap || controller.signal.aborted) return;
            recent.current.delete(key);
            recent.current.set(key, { source, bitmap });
            // Two local previews allow switching back and forth. The cache goes
            // away with this photograph and never holds the full-size original.
            while (recent.current.size > 2) recent.current.delete(recent.current.keys().next().value!);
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
  }, [key, source, plain, hit]);
  return { image: plain ?? hit ?? sample ?? image, error };
}
