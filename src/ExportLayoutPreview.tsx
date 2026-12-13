import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CaretLeft, CaretRight } from "@phosphor-icons/react";
import { documentPreviewImage } from "./TemplatePreview";
import type { PhotoAsset } from "./types";
import type { OutputProof } from "./delivery-proof";

type PreparedProof = { source: PhotoAsset; style?: string; image: HTMLImageElement };

// Mount the exact node that was decoded. In WebKit assigning the same data
// URL to a newly mounted image can still leave one blank frame on navigation.
function DecodedProof({ image, label }: { image: HTMLImageElement; label: string }) {
  const parent = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = parent.current!;
    image.alt = label;
    root.replaceChildren(image);
    return () => image.remove();
  }, [image, label]);
  return <div className="decoded-proof" ref={parent} />;
}
async function prepareImage(url: string) {
  const image = new Image();
  image.draggable = false;
  image.src = url;
  await image.decode();
  return image;
}
export function ExportLayoutPreview({
  proof,
  valid,
  onNavigate,
}: {
  proof: OutputProof;
  valid: boolean;
  onNavigate: (key: string) => void;
}) {
  // Rebuilding a delivery plan also happens for quality, name, path, and
  // privacy changes. None of these change the pixels in this layout proof.
  const photo = proof?.photo;
  const style = proof && JSON.stringify(proof.item.document);
  const request = useMemo(
    () =>
      proof && valid
        ? { source: proof.source, style, photo: proof.photo, doc: proof.item.document }
        : undefined,
    [proof?.source, style, valid],
  );
  const recent = useRef<PreparedProof[]>([]);
  const retain = (source: PhotoAsset, style: string | undefined, image: HTMLImageElement) => {
    recent.current = [
      { source, style, image },
      ...recent.current.filter((c) => c.source !== source || c.style !== style),
    ].slice(0, 4);
  };
  const [result, setResult] = useState<{
    request: typeof request;
    image?: HTMLImageElement;
    error?: string;
  }>();
  const [retry, setRetry] = useState(0);
  const cacheHit =
    request &&
    recent.current.find((entry) => entry.source === request.source && entry.style === request.style);
  const image = cacheHit?.image ?? (result?.request === request ? result?.image : undefined);
  const error = result?.request === request ? result?.error : undefined;
  useEffect(() => {
    if (!request) return;
    if (cacheHit) {
      if (recent.current[0] !== cacheHit)
        recent.current = [cacheHit, ...recent.current.filter((c) => c !== cacheHit)];
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    async function render(current: NonNullable<typeof request>) {
      try {
        const url = await documentPreviewImage(current.doc, current.photo, signal, 980);
        if (signal.aborted) return;
        if (!url) throw Error("未完成，请重试");
        const decoded = await prepareImage(url);
        if (signal.aborted) return;
        retain(current.source, current.style, decoded);
        setResult({ request: current, image: decoded });
      } catch (cause) {
        if (!signal.aborted) setResult({ request: current, error: `排版预览失败：${String(cause)}` });
      }
    }
    // Coalesce dimension typing, but do not block stepping to the next photo.
    const delay = recent.current[0]?.source === request.source ? 65 : 0;
    const timer = window.setTimeout(() => void render(request), delay);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [request, retry, cacheHit]);
  // Decode only the two adjacent local thumbnail proofs after a pause.
  // Holding a key cancels speculative work. No source file or encoder calls.
  useEffect(() => {
    if (!image || !request || !proof?.neighbours.length) return;
    const controller = new AbortController();
    const { signal } = controller;
    const queue = proof.neighbours;
    const timer = window.setTimeout(async () => {
      for (const entry of queue) {
        if (signal.aborted) return;
        const style = JSON.stringify(entry.doc);
        if (recent.current.some((c) => c.source === entry.source && c.style === style)) continue;
        try {
          const url = await documentPreviewImage(entry.doc, entry.photo, signal, 980);
          if (signal.aborted) return;
          if (url) {
            const decoded = await prepareImage(url);
            if (!signal.aborted) retain(entry.source, style, decoded);
          }
        } catch {
          /* A foreground request owns the error and retry UI. */
        }
      }
    }, 225);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [request, image, proof?.next, proof?.previous]);
  return (
    <div className="export-layout-preview">
      <div className="export-layout-image" aria-busy={!!request && !image && !error}>
        {image ? (
          <DecodedProof image={image} label={`${photo?.fileName} 的导出排版预览`} />
        ) : !valid ? (
          <span>先设置有效的成品尺寸</span>
        ) : error ? (
          <span role="alert">
            {error}
            <button type="button" className="restore-field" onClick={() => setRetry((value) => value + 1)}>
              重试排版预览
            </button>
          </span>
        ) : (
          <span className={photo ? "proof-wait" : undefined}>
            {photo ? "正在生成排版预览…" : "当前范围没有照片"}
          </span>
        )}
      </div>
      <div
        className="proof-navigation"
        title={proof && proof.total > 1 ? "PageUp / PageDown 翻看样例，不改变导出范围" : undefined}
        onKeyDown={(event) => {
          if (!proof || event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey)
            return;
          const next =
            event.key === "ArrowLeft" ? proof.previous : event.key === "ArrowRight" ? proof.next : undefined;
          if (next) {
            event.preventDefault();
            onNavigate(next);
          }
        }}
      >
        <p title={photo?.fileName} aria-live="polite">
          {photo?.fileName || "成品排版"}
        </p>
        {proof && proof.total > 1 && (
          <>
            <button
              type="button"
              aria-label="上一张导出样例"
              title="上一张导出样例"
              aria-disabled={!proof.previous}
              onClick={() => proof.previous && onNavigate(proof.previous)}
            >
              <CaretLeft />
            </button>
            <span>
              {proof.index + 1} / {proof.total}
            </span>
            <button
              type="button"
              aria-label="下一张导出样例"
              title="下一张导出样例"
              aria-disabled={!proof.next}
              onClick={() => proof.next && onNavigate(proof.next)}
            >
              <CaretRight />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
