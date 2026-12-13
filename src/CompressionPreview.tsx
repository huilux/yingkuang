import { pixelDetail, pixelLabel } from "./pixels";
import { rangeStyle } from "./EditorControls";
import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { reveal, stopReveal } from "./workspace/navigation-motion";

export type CompressionPreviewResult = {
  dataUrl: string;
  beforeDataUrl: string;
  bytes: number;
  quality: number;
  width: number;
  height: number;
};

type Position = { x: number; y: number };
function position(node: HTMLElement): Position {
  return {
    x: (node.scrollLeft + node.clientWidth / 2) / Math.max(1, node.scrollWidth),
    y: (node.scrollTop + node.clientHeight / 2) / Math.max(1, node.scrollHeight),
  };
}
function align(node: HTMLElement, center: Position) {
  const left = center.x * node.scrollWidth - node.clientWidth / 2;
  const top = center.y * node.scrollHeight - node.clientHeight / 2;
  if (Math.abs(node.scrollLeft - left) > 0.75) node.scrollLeft = left;
  if (Math.abs(node.scrollTop - top) > 0.75) node.scrollTop = top;
}

function CompressionPair({ value }: { value: CompressionPreviewResult }) {
  const [zoom, setZoom] = useState(100);
  const root = useRef<HTMLDivElement>(null);
  const center = useRef<Position>({ x: 0.5, y: 0.5 });
  const pan = useRef<{ id: number; x: number; y: number; left: number; top: number } | undefined>(undefined);
  const panes = () => root.current?.querySelectorAll<HTMLElement>(".compression-pane");
  function match() {
    panes()?.forEach((el) => align(el, center.current));
  }
  useLayoutEffect(match, [zoom]);
  useLayoutEffect(() => {
    const box = root.current!;
    const parent = box.closest<HTMLElement>(".export-main");
    if (!parent) return;
    const shift =
      (box.nextElementSibling ?? box).getBoundingClientRect().bottom -
      parent.getBoundingClientRect().bottom +
      12;
    if (shift > 0) reveal(parent, "scrollTop", parent.scrollTop + shift, true);
    return () => stopReveal(parent);
  }, [value]);
  function sync(el: HTMLElement) {
    const next = position(el);
    center.current = next;
    panes()?.forEach((other) => {
      if (other !== el && other.scrollWidth && other.clientWidth) align(other, next);
    });
  }
  function start(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || !e.isPrimary) return;
    const el = e.currentTarget;
    if (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    pan.current = { id: e.pointerId, x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
  }
  return (
    <>
      <label className="field">
        <span>对比缩放 {zoom}%</span>
        <input
          aria-label="压缩对比缩放"
          type="range"
          style={rangeStyle(zoom, 100, 300)}
          min="100"
          max="300"
          step="25"
          value={zoom}
          onChange={(event) => setZoom(Number(event.currentTarget.value))}
        />
      </label>
      <div className="compression-preview-images" ref={root}>
        {[
          { label: "压缩前", url: value.beforeDataUrl },
          { label: "压缩后", url: value.dataUrl },
        ].map((item) => (
          <figure key={item.label}>
            <figcaption>{item.label}</figcaption>
            <div
              className="compression-pane"
              role="group"
              aria-label={item.label + "预览，同步查看细节"}
              tabIndex={0}
              onScroll={(e) => sync(e.currentTarget)}
              onPointerDown={start}
              onDoubleClick={(event) => {
                const el = event.currentTarget;
                const box = el.getBoundingClientRect();
                center.current = {
                  x: (el.scrollLeft + event.clientX - box.left) / el.scrollWidth,
                  y: (el.scrollTop + event.clientY - box.top) / el.scrollHeight,
                };
                setZoom(zoom === 100 ? 200 : 100);
              }}
              onKeyDown={(event) => {
                const delta: Record<string, [number, number]> = {
                  ArrowLeft: [-1, 0],
                  ArrowRight: [1, 0],
                  ArrowUp: [0, -1],
                  ArrowDown: [0, 1],
                };
                const step = delta[event.key];
                if (!step || event.ctrlKey || event.altKey || event.metaKey) return;
                event.preventDefault();
                event.stopPropagation();
                const amount = event.shiftKey ? 80 : 24;
                event.currentTarget.scrollLeft += step[0] * amount;
                event.currentTarget.scrollTop += step[1] * amount;
                sync(event.currentTarget);
              }}
              onPointerMove={(e) => {
                const p = pan.current;
                if (p?.id !== e.pointerId) return;
                const el = e.currentTarget;
                el.scrollLeft = p.left + p.x - e.clientX;
                el.scrollTop = p.top + p.y - e.clientY;
                sync(el);
              }}
              onPointerUp={() => (pan.current = undefined)}
              onLostPointerCapture={() => (pan.current = undefined)}
              onPointerCancel={() => (pan.current = undefined)}
            >
              <img
                src={item.url}
                alt={`${item.label}的成品预览`}
                draggable={false}
                onLoad={match}
                style={{ width: `${zoom}%`, aspectRatio: `auto ${value.width} / ${value.height}` }}
              />
            </div>
          </figure>
        ))}
      </div>
      <p className="field-hint">双击放大或还原。拖动任一张图或按方向键，两侧同步移动。</p>
    </>
  );
}
export function CompressionPreview({
  fingerprint,
  disabled,
  onGenerate,
}: {
  fingerprint: string;
  disabled: boolean;
  onGenerate: () => Promise<CompressionPreviewResult>;
}) {
  const [result, setResult] = useState<{ value: CompressionPreviewResult; fingerprint: string }>(),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; fingerprint: string }>();
  const epoch = useRef(0);
  async function generate() {
    const current = ++epoch.current;
    setBusy(true);
    setError(undefined);
    const key = fingerprint;
    try {
      const value = await onGenerate();
      if (current === epoch.current) setResult({ value, fingerprint: key });
    } catch (error) {
      if (current === epoch.current) setError({ message: String(error), fingerprint: key });
    } finally {
      if (current === epoch.current) setBusy(false);
    }
  }
  return (
    <div className="compression-preview">
      <button
        className="button secondary"
        type="button"
        disabled={disabled || busy}
        onClick={() => void generate()}
      >
        {busy ? "正在编码预览…" : "生成实际 JPEG 压缩预览"}
      </button>
      <p className="field-hint">
        按当前规格编码左侧照片，显示实际体积和质量。对比图最长边 1600 像素，支持 6400 万像素以内的成品。
      </p>
      {error?.fingerprint === fingerprint && (
        <p role="alert" className="field-message">
          {error.message}
        </p>
      )}
      {result && (
        <>
          <p role="status" title={pixelDetail(result.value)}>
            {result.fingerprint === fingerprint ? "当前设置" : "设置已变化，请重新生成"} ·{" "}
            {(result.value.bytes / 1024).toFixed(1)} KiB · 质量 {result.value.quality} ·{" "}
            {pixelLabel(result.value)}
          </p>
          <CompressionPair value={result.value} />
        </>
      )}
    </div>
  );
}
