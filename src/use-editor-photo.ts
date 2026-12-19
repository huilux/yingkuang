import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ResourceCache } from "./resource-cache";
import type { PhotoAsset } from "./types";

// Keep compressed browser originals, never all decoded full-size bitmaps.
const browserFiles = new Map<string, Blob>();
export function retainBrowserPhoto(id: string, file: Blob) {
  browserFiles.set(id, file);
}
export function releaseBrowserPhoto(id: string) {
  browserFiles.delete(id);
  editorPhotos.remove((key) => key.startsWith(`${id}\0`));
}
export function releaseBrowserPhotos() {
  browserFiles.clear();
  editorPhotos.clear();
}
const editorEdge = 4096;
const editorPhotos = new ResourceCache<HTMLImageElement | HTMLCanvasElement>(
  // Retain two neighboring views even for square crops. At most 128 MiB
  // of RGBA pixels or three smaller decodes, whichever is reached first.
  2 * editorEdge * editorEdge,
  3,
  (image) => image.width * image.height,
);
export const photoKey = (photo: PhotoAsset) =>
  `${photo.id}\0${photo.path}\0${photo.sourceRevision ?? photo.thumbnailDataUrl}`;
// A large template trial can share decoded pixels without requesting another
// original or changing which photos are retained.
export function cachedEditorPhoto(photo: PhotoAsset) {
  return editorPhotos.peek(photoKey(photo));
}

export function invalidateEditorPhoto(photo: PhotoAsset) {
  editorPhotos.remove((key) => key === photoKey(photo));
}

type EditorImage = HTMLImageElement | HTMLCanvasElement;
async function decodeEditorPhoto(photo: PhotoAsset): Promise<EditorImage> {
  const file = browserFiles.get(photo.id);
  if (file) {
    const bitmap = await createImageBitmap(file);
    try {
      const scale = Math.min(1, editorEdge / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("无法生成高清编辑图");
      context.imageSmoothingQuality = "high";
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas;
    } finally {
      bitmap.close();
    }
  }
  const source = await invoke<string>("load_editor_photo", {
    path: photo.path,
    sourceRevision: photo.sourceRevision,
  });
  const decoded = new Image();
  decoded.src = source;
  await decoded.decode();
  return decoded;
}

type PhotoView = { key: string; image: EditorImage | null; loading: boolean; error: string };
export function useEditorPhoto(photo: PhotoAsset) {
  const identity = photoKey(photo);
  const [revision, setRevision] = useState(0);
  const key = revision + "\0" + identity;
  const [view, setView] = useState<PhotoView>();
  const retry = useCallback(() => {
    invalidateEditorPhoto(photo);
    setRevision((n) => n + 1);
  }, [identity]);
  useEffect(() => {
    let cancelled = false;
    let image: EditorImage | null = null;
    async function load() {
      // StrictMode can throw away the first effect before any IPC starts.
      await Promise.resolve();
      if (cancelled) return;
      const canDecode = browserFiles.has(photo.id) || !!(photo.path && "__TAURI_INTERNALS__" in window);
      if (!editorPhotos.peek(identity)) {
        const thumbnail = new Image();
        thumbnail.src = photo.thumbnailDataUrl;
        try {
          await thumbnail.decode();
          if (cancelled) return;
          image = thumbnail;
          setView({ key, image, loading: canDecode, error: "" });
        } catch (cause) {
          // A damaged preview must not block a still-readable local original.
          if (cancelled) return;
          if (!canDecode) throw cause;
        }
      }
      if (!canDecode) return;
      const next = await editorPhotos.read(identity, () => decodeEditorPhoto(photo));
      if (!cancelled) setView({ key, image: next, loading: false, error: "" });
    }
    void load().catch((cause) => {
      if (!cancelled) setView({ key, image, loading: false, error: String(cause) });
    });
    return () => {
      cancelled = true;
    };
  }, [identity, key, photo.thumbnailDataUrl]);
  // Never show the previous photo for a frame under the new filename, or
  // flash the low-resolution thumbnail if decoded pixels already exist.
  const cached = view?.key === key ? undefined : editorPhotos.peek(identity);
  const result = view?.key === key ? view : { image: cached ?? null, error: "", loading: !cached };
  return { image: result.image, error: result.error, loading: result.loading, retry };
}
