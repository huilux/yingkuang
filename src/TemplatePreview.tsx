import { ensureFontsLoaded, fontMetricsRevision, fontsChangedEvent } from "./font-library";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { PersonalProfileContext } from "./use-personal-profile";
import { calculateGeometry, layerPosition, templateLayoutFor, resolveLayerText } from "./editor-model";
import { isVisible } from "./canvas-camera";
import { isGraphicSource, isNonTextSource, paintGraphicLayer } from "./layer-graphics";
import { extractPhotoPalette } from "./photo-colors";
import { cachedEditorPhoto } from "./use-editor-photo";
import { previewOrientation } from "./photo-crop";
import { rotatedPhotoBitmap } from "./photo-transform";
import { rasterize } from "./use-preview-backdrop";
import type { EditorDocument, PhotoAsset, TemplateRecord } from "./types";
import { resolveBrowserLayout } from "./browser-layout";
import { layoutWatermarkText, paintWatermarkText } from "./watermark-text";
import { isBrandImage, markTint } from "./brand-marks";
import { loadMarkPreview } from "./signature-image";
import { signatureDimensions } from "./personal-profile";

export const templatePreviewRetryEvent = "yingkuang-template-preview-retry";

const MAX_PREVIEW_CACHE = 72;
const MAX_CONCURRENT_PREVIEWS = 3;
const previewCache = new Map<string, string>();
const objectIds = new WeakMap<object, number>();
let nextObjectId = 1;

function objectToken(value: object | undefined): number {
  if (!value) return 0;
  let id = objectIds.get(value);
  if (!id) {
    id = nextObjectId++;
    objectIds.set(value, id);
  }
  return id;
}

export function clearTemplatePreviewCache(): void {
  previewCache.clear();
}

export const retryTemplatePreviews = () => {
  clearTemplatePreviewCache();
  window.dispatchEvent(new Event(templatePreviewRetryEvent));
};

if (typeof window !== "undefined") {
  window.addEventListener(fontsChangedEvent, clearTemplatePreviewCache);
}

type QueuedTask = {
  signal: AbortSignal;
  run: () => void;
};
let activePreviewTasks = 0;
let previewFrame: number | undefined;
const previewQueue: QueuedTask[] = [];

// Stagger thumbnail starts so opening a panel doesn't land a whole batch
// of SVG filters, text layout and JPEG encodes on its first animation frame.
function drainPreviewQueue(): void {
  if (previewFrame !== undefined || activePreviewTasks >= MAX_CONCURRENT_PREVIEWS || !previewQueue.length) return;
  previewFrame = requestAnimationFrame(() => {
    previewFrame = undefined;
    const next = previewQueue.shift();
    if (next && !next.signal.aborted) {
      activePreviewTasks++;
      next.run();
    }
    drainPreviewQueue();
  });
}

function enqueuePreview<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T | null> {
  if (signal.aborted) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const task: QueuedTask = {
      signal,
      run() {
        work()
          .then(resolve, reject)
          .finally(() => {
            activePreviewTasks = Math.max(0, activePreviewTasks - 1);
            drainPreviewQueue();
          });
      },
    };
    const onAbort = () => {
      const idx = previewQueue.indexOf(task);
      if (idx >= 0) previewQueue.splice(idx, 1);
      resolve(null);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    previewQueue.push(task);
    drainPreviewQueue();
  });
}

function readPreviewCache(key: string): string | undefined {
  const hit = previewCache.get(key);
  if (hit !== undefined) {
    previewCache.delete(key);
    previewCache.set(key, hit);
  }
  return hit;
}

function writePreviewCache(key: string, value: string): void {
  previewCache.delete(key);
  if (previewCache.size >= MAX_PREVIEW_CACHE) {
    const oldest = previewCache.keys().next().value;
    if (oldest !== undefined) previewCache.delete(oldest);
  }
  previewCache.set(key, value);
}

function previewCacheKey(
  template: TemplateRecord,
  photo: PhotoAsset | undefined,
  profile: PhotoAsset["profile"] | undefined,
  maxSize: number,
  orientation: "auto" | "landscape" | "portrait",
): string {
  return [
    template.id,
    template.updatedAt,
    template.cover.length > 96 ? `${template.cover.length}:${template.cover.slice(-24)}` : template.cover,
    objectToken(template.layouts.landscape),
    objectToken(template.layouts.portrait),
    objectToken(photo),
    photo && maxSize > 720 ? objectToken(cachedEditorPhoto(photo)) : 0,
    photo ? `${photo.width}x${photo.height}:${photo.thumbnailDataUrl.slice(-16)}` : "cover",
    objectToken(profile),
    maxSize,
    orientation,
    fontMetricsRevision(),
  ].join("|");
}

const PreviewFailures = createContext<{
  failed: boolean;
  report: (id: string, failed: boolean) => void;
} | null>(null);

/** Keep retry outside template buttons and show it only for failures in this view. */
export function TemplatePreviewScope({ children }: { children: ReactNode }) {
  const [failures, setFailures] = useState<Set<string>>(() => new Set());
  const report = useCallback((id: string, failed: boolean) => {
    setFailures((current) => {
      if (current.has(id) === failed) return current;
      const next = new Set(current);
      if (failed) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  return (
    <PreviewFailures.Provider value={{ failed: failures.size > 0, report }}>
      {children}
    </PreviewFailures.Provider>
  );
}

export function TemplatePreviewRetry({ className = "button secondary" }: { className?: string }) {
  const status = useContext(PreviewFailures);
  return status?.failed ? (
    <button className={className} type="button" aria-label="重新加载模板预览" onClick={retryTemplatePreviews}>
      重试预览
    </button>
  ) : null;
}

const sampleMetadata = {
  make: "CAMERA",
  model: "X",
  camera: "CAMERA X",
  lens: "50mm F1.8",
  focalLength: "50mm",
  aperture: "f/2.8",
  shutter: "1/250s",
  iso: "ISO100",
  capturedAt: "2026:08:22",
};

// Reserve the same space for deferred previews as for the finished frame.
export function templatePreviewRatio(template: TemplateRecord, photo: PhotoAsset) {
  const layout = templateLayoutFor(template, photo);
  if (!layout) return 1;
  const { width, height } = calculateGeometry(photo, layout);
  return width / height;
}

async function previewImage(
  template: TemplateRecord,
  activePhoto: PhotoAsset | undefined,
  signal: AbortSignal,
  profile?: PhotoAsset["profile"],
  maxSize = 560,
  orientation: "auto" | "landscape" | "portrait" = "auto",
) {
  // The active photo already has dimensions. Only a cover needs inspection.
  let photo = activePhoto;
  if (!photo) {
    const cover = new Image();
    cover.src = template.cover;
    await cover.decode();
    if (signal.aborted) return null;
    const portraitOnly = orientation === "portrait" || (orientation === "auto" && !template.layouts.landscape && !!template.layouts.portrait);
    const landscapeForced = orientation === "landscape";
    const width = cover.naturalWidth, height = cover.naturalHeight;
    photo = {
      id: "template-preview",
      path: "",
      fileName: "预览照片",
      width,
      height,
      megapixels: (width * height) / 1_000_000,
      thumbnailDataUrl: template.cover,
      metadata: sampleMetadata,
      profile,
    };
    if (portraitOnly || landscapeForced) photo = previewOrientation(photo, portraitOnly ? "portrait" : "landscape");
  }
  const sourceDocument = templateLayoutFor(template, photo, orientation);
  if (!sourceDocument) return null;
  return documentPreviewImage(sourceDocument, photo, signal, maxSize, true);
}

export async function documentPreviewImage(
  sourceDocument: EditorDocument,
  photo: PhotoAsset,
  signal: AbortSignal,
  maxSize = 560,
  warmFrame = false,
  outputWidth?: number,
  dotDiameter = 2,
) {
  const source = photo.thumbnailDataUrl;
  await ensureFontsLoaded(
    sourceDocument.layers
      .filter((layer) => !isNonTextSource(layer.source) && isVisible(layer, sourceDocument.regions))
      .map((layer) => layer.fontFamily),
  );
  if (signal.aborted) return null;
  const document = resolveBrowserLayout(sourceDocument, photo, outputWidth ? {width:outputWidth,dotDiameter} : undefined);
  const geometry = calculateGeometry(photo, document);
  // Large layout proofs can reuse decoded alpha without a new file read.
  // The native JPEG thumbnail alone cannot represent transparent PNGs.
  const detail = maxSize > 720 ? cachedEditorPhoto(photo) : undefined;
  const oriented = detail && rotatedPhotoBitmap(detail, photo.width, photo.height, photo.crop?.rotation);
  const canvas = await rasterize(source, document.frame, geometry, signal, true, maxSize, photo, warmFrame, oriented);
  if (!canvas || signal.aborted) return null;
  await window.document.fonts.ready;
  if (signal.aborted) return null;
  const maxPaletteCount = document.layers
    .filter((layer) => isVisible(layer, document.regions) && layer.source === "paletteStrip" && !layer.paletteOptions?.colors?.length)
    .reduce((max, layer) => Math.max(max, layer.paletteOptions?.count ?? 5), 0);
  const paletteColors = maxPaletteCount > 0 ? await extractPhotoPalette(photo, maxPaletteCount) : [];
  if (signal.aborted) return null;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.save();
  context.scale(canvas.width / geometry.width, canvas.height / geometry.height);
  context.beginPath();
  context.rect(0, 0, geometry.width, geometry.height);
  context.clip();
  for (const layer of document.layers) {
    if (!isVisible(layer, document.regions)) continue;
    const label = resolveLayerText(layer, photo);
    const position = layerPosition(layer, geometry);
    context.save();
    context.translate(position.x, position.y);
    context.rotate((layer.rotation * Math.PI) / 180);
    const layout = layoutWatermarkText(layer, label);
    const signature =
      (layer.source === "signatureImage"||isBrandImage(layer.source,label)) && signatureDimensions(label)
        ? await loadMarkPreview(label,markTint(layer,document.frame),layer.brandOptions?.round)
        : null;
    if (signal.aborted) {
      context.restore();
      context.restore();
      return null;
    }
    context.translate(-layout.width / 2, -layout.height / 2);
    context.globalAlpha = layer.opacity;
    if (signature) context.drawImage(signature, 0, 0, layout.width, layout.height);
    else if (isGraphicSource(layer.source)) paintGraphicLayer(context, layer, paletteColors, outputWidth ? outputWidth / geometry.width : undefined);
    else if (layer.source !== "signatureImage") paintWatermarkText(context, layout, layer.color);
    context.restore();
  }
  context.restore();
  return canvas.toDataURL("image/jpeg", 0.86);
}

// One observer per scroll surface. Offscreen rows keep their labels, hit
// targets and keyboard position, without holding raster data for every photo.
const observers = new WeakMap<Element, IntersectionObserver>();
const listeners = new WeakMap<Element, (near: boolean) => void>();

function usePreviewVisibility(defer: boolean) {
  const ref = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || !defer) return;
    const root = node.closest("[data-preview-scroll]");
    if (!root || typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    let observer = observers.get(root);
    if (!observer) {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) listeners.get(entry.target)?.(entry.isIntersecting);
        },
        { root, rootMargin: "200px" },
      );
      observers.set(root, observer);
    }
    listeners.set(node, setNear);
    observer.observe(node);
    return () => {
      observer.unobserve(node);
      listeners.delete(node);
    };
  }, [defer]);
  return { ref, visible: !defer || near };
}

export function TemplatePreview({
  template,
  photo,
  className = "",
  maxSize = 560,
  orientation = "auto",
  fallback,
  defer = false,
  aspectRatio,
  loading,
}: {
  fallback?: ReactNode;
  aspectRatio?: number;
  loading?: ReactNode;
  maxSize?: number;
  orientation?: "auto" | "landscape" | "portrait";
  template: TemplateRecord;
  photo?: PhotoAsset;
  className?: string;
  defer?: boolean;
}) {
  const { ref, visible } = usePreviewVisibility(defer);
  const profile = useContext(PersonalProfileContext);
  const reportFailure = useContext(PreviewFailures)?.report;
  const id = useId();
  const [image, setImage] = useState("");
  const [error, setError] = useState("");
  const [fontRevision, setFontRevision] = useState(0);
  useEffect(() => {
    reportFailure?.(id, !!error);
    return () => reportFailure?.(id, false);
  }, [id, error, reportFailure]);
  useEffect(() => {
    if (!visible) return;
    const changed = () => setFontRevision((value) => value + 1);
    window.addEventListener(fontsChangedEvent, changed);
    window.addEventListener(templatePreviewRetryEvent, changed);
    return () => {
      window.removeEventListener(fontsChangedEvent, changed);
      window.removeEventListener(templatePreviewRetryEvent, changed);
    };
  }, [visible]);
  useEffect(() => {
    setError("");
    if (!visible) {
      setImage("");
      return;
    }
    const cacheKey = previewCacheKey(template, photo, profile, maxSize, orientation);
    const cached = readPreviewCache(cacheKey);
    if (cached) {
      setImage(cached);
      return;
    }
    setImage("");
    const controller = new AbortController();
    void enqueuePreview(controller.signal, () =>
      previewImage(template, photo, controller.signal, profile, maxSize, orientation),
    )
      .then((result) => {
        if (!controller.signal.aborted) {
          if (result) {
            writePreviewCache(cacheKey, result);
            setImage(result);
          } else {
            setError("无法生成模板预览，请重试");
          }
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
      });
    return () => controller.abort();
  }, [template, photo, fontRevision, profile, maxSize, orientation, visible]);
  if (error && fallback) return fallback;
  return (
    <span ref={ref} className={`template-preview ${className}`} style={{ aspectRatio }}>
      {image ? (
        <img src={image} alt="" />
      ) : error ? (
        <span
          className="template-preview-error"
          role="img"
          aria-label={`${template.name}预览失败：${error}`}
          title={error}
        >
          <strong>预览未完成</strong>
          <small>{error}</small>
          <small>可点击“重试预览”；缺少字体时请先导入字体。</small>
        </span>
      ) : (
        (loading ?? (
          <span className="template-preview-loading" role="img" aria-label={`${template.name}预览正在生成`} />
        ))
      )}
    </span>
  );
}
