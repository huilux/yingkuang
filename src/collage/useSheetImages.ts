import { useEffect, useMemo, useRef, useState } from "react";
import { documentPreviewImage } from "../TemplatePreview";
import { ensureFontsLoaded } from "../font-library";
import { contactSheetDocument } from "../contact-sheet";
import type { PhotoAsset, EditorDocument } from "../types";

type Cached = { photo: PhotoAsset; document: EditorDocument; url: string; size: number };
// Keep a small working set when alternating drafts. Visible images belong to
// React. Only thumbnail-size results are retained for a later visit.
const pixels = 12_000_000;
type PreviewCache = { entries: Map<string, Cached>; pixels: number };
function keep(cache: PreviewCache, key: string, entry: Cached) {
  const previous = cache.entries.get(key);
  if (previous) cache.pixels -= previous.size ** 2;
  cache.entries.delete(key);
  cache.entries.set(key, entry);
  cache.pixels += entry.size ** 2;
  while (cache.entries.size > 72 || cache.pixels > pixels) {
    const first = cache.entries.entries().next().value;
    if (!first) break;
    cache.pixels -= first[1].size ** 2;
    cache.entries.delete(first[0]);
  }
}

export function useSheetImages(
  photos: PhotoAsset[],
  documents: Record<string, EditorDocument>,
  decorated: boolean,
) {
  const cache = useRef<PreviewCache>({ entries: new Map(), pixels: 0 });
  const [revision, refresh] = useState(0);
  const [error, setError] = useState("");
  const size = Math.max(36, Math.min(560, Math.floor(Math.sqrt(10_000_000 / Math.max(1, photos.length)))));
  // A rearrangement uses the same inputs. Do not drop or restart a queued
  // decode solely because the position of an already visible photo changed.
  const sources = useRef<PhotoAsset[]>([]);
  const batch = useMemo(() => {
    const previous = sources.current;
    if (photos.length === previous.length) {
      const existing = new Set(previous);
      if (photos.every((photo) => existing.has(photo))) return previous;
    }
    return photos;
  }, [photos]);
  const request = useMemo(() => {
    const available = new Map<string, string>();
    const queue: { photo: PhotoAsset; key: string }[] = [];
    for (const photo of batch) {
      const key = `${decorated ? 1 : 0}:${size}:${photo.id}`;
      const found = cache.current.entries.get(key);
      if (found && found.photo === photo && found.document === documents[photo.id]) {
        available.set(photo.id, found.url);
      } else if (documents[photo.id] && !decorated && !photo.crop && batch.length <= 36) {
        available.set(photo.id, photo.thumbnailDataUrl);
      } else queue.push({ photo, key });
    }
    return { available, queue };
  }, [batch, documents, decorated, size, revision]);
  const [loaded, setLoaded] = useState<{ request: typeof request; images: Map<string, string> }>();
  const images = loaded?.request === request ? loaded.images : request.available;
  useEffect(() => {
    sources.current = batch;
    setError("");
    if (!request.queue.length) {
      setLoaded(undefined);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const results = new Map(request.available);
    let cursor = 0,
      last = performance.now();
    async function load() {
      while (!signal.aborted && cursor < request.queue.length) {
        const { photo, key } = request.queue[cursor++];
        const document = documents[photo.id];
        if (!document) throw Error(`${photo.fileName} 的编辑记录不可用`);
        const url = await documentPreviewImage(
          contactSheetDocument(document, decorated),
          photo,
          signal,
          size,
        );
        if (signal.aborted) return;
        if (!url) throw Error(`${photo.fileName} 的预览不可用`);
        keep(cache.current, key, { photo, document, size, url });
        results.set(photo.id, url);
        if (performance.now() - last > 110) {
          last = performance.now();
          setLoaded({ request, images: new Map(results) });
        }
      }
    }
    void ensureFontsLoaded(["Space Mono"])
      .then(() => Promise.all(Array.from({ length: Math.min(3, request.queue.length) }, load)))
      .then(() => {
        if (!signal.aborted) setLoaded({ request, images: results });
      })
      .catch((cause) => {
        if (!signal.aborted) {
          controller.abort();
          setError(String(cause));
        }
      });
    return () => controller.abort();
  }, [batch, decorated, documents, request, size]);
  return {
    images,
    error,
    revision,
    retry: () => {
      cache.current.entries.clear();
      cache.current.pixels = 0;
      refresh((n) => n + 1);
    },
  };
}
