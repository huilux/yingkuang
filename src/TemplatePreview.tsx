import { ensureFontsLoaded, fontsChangedEvent } from "./font-library";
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
import { calculateGeometry, layerPosition, photoOrientation, resolveLayerText } from "./editor-model";
import { isVisible } from "./canvas-camera";
import { rasterize } from "./use-preview-backdrop";
import type { EditorDocument, PhotoAsset, TemplateRecord } from "./types";
import { resolveBrowserLayout } from "./browser-layout";
import { layoutWatermarkText, paintWatermarkText } from "./watermark-text";
import { loadSignatureImage } from "./signature-image";
import { signatureDimensions } from "./personal-profile";

export const templatePreviewRetryEvent = "yingkuang-template-preview-retry";
export const retryTemplatePreviews = () => window.dispatchEvent(new Event(templatePreviewRetryEvent));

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

async function previewImage(
  template: TemplateRecord,
  activePhoto: PhotoAsset | undefined,
  signal: AbortSignal,
  profile?: PhotoAsset["profile"],
  maxSize = 560,
) {
  // The active photo already has dimensions. Only a cover needs inspection.
  let photo = activePhoto;
  if (!photo) {
    const cover = new Image();
    cover.src = template.cover;
    await cover.decode();
    if (signal.aborted) return null;
    const portraitOnly = !template.layouts.landscape && !!template.layouts.portrait;
    const width = portraitOnly ? 1000 : cover.naturalWidth;
    const height = portraitOnly ? 1500 : cover.naturalHeight;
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
  }
  const sourceDocument =
    template.layouts[photoOrientation(photo)] ?? template.layouts.landscape ?? template.layouts.portrait;
  if (!sourceDocument) return null;
  return documentPreviewImage(sourceDocument, photo, signal, maxSize, true);
}

export async function documentPreviewImage(
  sourceDocument: EditorDocument,
  photo: PhotoAsset,
  signal: AbortSignal,
  maxSize = 560,
  warmFrame = false,
) {
  const source = photo.thumbnailDataUrl;
  await ensureFontsLoaded(
    sourceDocument.layers
      .filter((layer) => layer.source !== "signatureImage" && isVisible(layer, sourceDocument.regions))
      .map((layer) => layer.fontFamily),
  );
  const document = resolveBrowserLayout(sourceDocument, photo);
  const geometry = calculateGeometry(photo, document);
  const canvas = await rasterize(source, document.frame, geometry, signal, true, maxSize, photo, warmFrame);
  if (!canvas || signal.aborted) return null;
  await ensureFontsLoaded(
    document.layers
      .filter((layer) => layer.source !== "signatureImage" && isVisible(layer, document.regions))
      .map((layer) => layer.fontFamily),
  );
  await window.document.fonts.ready;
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
      layer.source === "signatureImage" && signatureDimensions(label)
        ? await loadSignatureImage(label)
        : null;
    if (signal.aborted) {
      context.restore();
      context.restore();
      return null;
    }
    context.translate(-layout.width / 2, -layout.height / 2);
    context.globalAlpha = layer.opacity;
    if (signature) context.drawImage(signature, 0, 0, layout.width, layout.height);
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
  fallback,
  defer = false,
  loading,
}: {
  fallback?: ReactNode;
  loading?: ReactNode;
  maxSize?: number;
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
    setImage("");
    setError("");
    if (!visible) return;
    const controller = new AbortController();
    void previewImage(template, photo, controller.signal, profile, maxSize)
      .then((result) => {
        if (!controller.signal.aborted) {
          if (result) setImage(result);
          else setError("无法生成模板预览，请重试");
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
      });
    return () => controller.abort();
  }, [template, photo, fontRevision, profile, maxSize, visible]);
  if (error && fallback) return fallback;
  return (
    <span ref={ref} className={`template-preview ${className}`}>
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
