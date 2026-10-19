import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ResourceCache } from "./resource-cache";
import type { PhotoAsset } from "./types";

// Keep compressed browser originals, never all decoded full-size bitmaps.
const browserFiles = new Map<string, Blob>();
export function retainBrowserPhoto(id: string, file: Blob) { browserFiles.set(id, file); }
export function releaseBrowserPhoto(id: string) { browserFiles.delete(id); editorPhotos.remove(key => key.startsWith(`${id}\0`)); }
export function releaseBrowserPhotos() { browserFiles.clear(); editorPhotos.clear(); }
const editorPhotos = new ResourceCache<HTMLImageElement | HTMLCanvasElement>(24_000_000, 3, image => image.width * image.height);
const photoKey = (photo: PhotoAsset) => `${photo.id}\0${photo.path}\0${photo.thumbnailDataUrl}`;
export function invalidateEditorPhoto(photo: PhotoAsset) { editorPhotos.remove(key => key === photoKey(photo)); }

export function useEditorPhoto(photo: PhotoAsset) {
  const [image, setImage] = useState<HTMLImageElement | HTMLCanvasElement | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const retry = useCallback(() => { invalidateEditorPhoto(photo); setRevision(value => value + 1); }, [photo.id, photo.path, photo.thumbnailDataUrl]);
  useEffect(() => {
    let cancelled = false;
    setImage(null);
    setError(false);
    setLoading(true);
    async function load() {
      // Avoid duplicate IPC work from StrictMode's discarded first effect.
      await Promise.resolve();
      if (cancelled) return;
      const fallback = new Image();
      fallback.src = photo.thumbnailDataUrl;
      await fallback.decode();
      if (cancelled) return;
      setImage(fallback);
      if (!browserFiles.has(photo.id) && (!photo.path || !("__TAURI_INTERNALS__" in window))) return;
      const next = await editorPhotos.read(photoKey(photo), async () => {
        const file = browserFiles.get(photo.id);
        if (file) {
          const bitmap = await createImageBitmap(file);
          try {
            const scale = Math.min(1, 4096 / Math.max(bitmap.width, bitmap.height));
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            const context = canvas.getContext("2d");
            if (!context) throw new Error("无法生成高清编辑图");
            context.imageSmoothingQuality = "high";
            context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            return canvas;
          } finally { bitmap.close(); }
        }
        const source = await invoke<string>("load_editor_photo", { path: photo.path });
        const decoded = new Image(); decoded.src = source;
        await decoded.decode();
        return decoded;
      });
      if (!cancelled) setImage(next);
    }
    void load().catch(() => { if (!cancelled) setError(true); }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [photo.id, photo.path, photo.thumbnailDataUrl, revision]);
  return { image, error, loading, retry };
}
