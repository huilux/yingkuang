import { useEffect, useState } from "react";
import { ensureFontsLoaded, fontsChangedEvent } from "../font-library";
import { layoutWatermarkText, paintWatermarkText } from "../watermark-text";
import type { WatermarkLayer } from "../types";
import type { ContactSheetLayout } from "../contact-sheet";

type MarkImage = { src: string; width: number; height: number };
async function buildMarkImage(mark: WatermarkLayer, signature?: string): Promise<MarkImage> {
  const image = mark.source === "signatureImage";
  if (image && !signature) throw Error("尚未设置图片签名");
  if (!image) await ensureFontsLoaded([mark.fontFamily]);
  const metrics = layoutWatermarkText(mark, image ? signature! : mark.customValue);
  const { width, height } = metrics;
  if (image) return { src: signature!, width, height };
  if (metrics.overflow) throw Error("文字过长，请减少行数");
  // Rasterize only the label; moving it must not redraw the photos or type.
  const canvas = document.createElement("canvas");
  const scale = Math.min(2.5, 4096 / Math.max(width + 12, height + 12));
  const w = width + 12,
    h = height + 12;
  canvas.width = Math.max(1, Math.ceil(w * scale));
  canvas.height = Math.max(1, Math.ceil(h * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("无法预览拼图水印");
  ctx.scale(scale, scale);
  ctx.translate(6, 6);
  paintWatermarkText(ctx, metrics, mark.color);
  return { src: canvas.toDataURL(), width: w, height: h };
}

export function MarkPreview({
  mark,
  signature,
  layout,
  selected,
}: {
  mark: WatermarkLayer;
  signature?: string;
  layout: ContactSheetLayout;
  selected: boolean;
}) {
  const [image, setImage] = useState<MarkImage>(),
    [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const updated = () => refresh((n) => n + 1);
    window.addEventListener(fontsChangedEvent, updated);
    return () => window.removeEventListener(fontsChangedEvent, updated);
  }, []);
  useEffect(() => {
    let current = true;
    void buildMarkImage(mark, signature)
      .then((result) => {
        if (current) {
          setImage(result);
          setError("");
        }
      })
      .catch((err) => {
        if (current) {
          setImage(undefined);
          setError(String(err));
        }
      });
    return () => {
      current = false;
    };
  }, [
    mark.source,
    mark.fontSize,
    mark.fontFamily,
    mark.fontWeight,
    mark.customValue,
    mark.color,
    signature,
    revision,
  ]);
  const scale = Math.min(layout.width, layout.height) / 1000;
  const w = image?.width ?? 0,
    h = image?.height ?? 0;
  return (
    <g
      className="collage-print-mark"
      data-mark={mark.id}
      data-selected={(selected && !!image) || undefined}
      transform={`translate(${layout.width * mark.x} ${layout.height * mark.y}) rotate(${mark.rotation}) scale(${scale})`}
    >
      {image && (
        <>
          <image x={-w / 2} y={-h / 2} width={w} height={h} href={image.src} opacity={mark.opacity} />
          <rect
            x={-w / 2}
            y={-h / 2}
            width={w}
            height={h}
            fill="transparent"
            stroke={selected ? "#549ef5" : "none"}
            vectorEffect="non-scaling-stroke"
            strokeWidth={1.4}
          />
        </>
      )}
      {error && (
        <text textAnchor="middle" role="alert" fontSize={18} fill="#c6573c">
          {error}
        </text>
      )}
    </g>
  );
}
