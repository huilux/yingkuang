import { fitTextBlock } from "./text-options";
import {
  fontMetricsRevision,
  missingFontCharacters,
  previewFontFamily,
  previewFontRuns,
} from "./font-library";
import { graphicLayerDimensions, isGraphicSource } from "./layer-graphics";
import type { WatermarkLayer } from "./types";
import type { WatermarkTextLayout, WatermarkTextRun } from "./ink-paint.ts";
export { paintWatermarkText, type WatermarkTextLayout, type WatermarkTextRun } from "./ink-paint.ts";
import { isBrandImage, markSize } from "./brand-marks";
import { signatureDimensions, signatureLayout } from "./personal-profile";

let context: CanvasRenderingContext2D | null;
let probe: HTMLCanvasElement | undefined;
let probeContext: CanvasRenderingContext2D | null;
type InkBounds = { left: number; right: number; top: number; bottom: number };
const inkCache = new Map<string, InkBounds>();
const measuredLabels = new Map<string, WatermarkTextLayout>();

// Neighboring photos often differ by just one field. Keep short text
// measurements independent of document position, without retaining images.
// Layout probes only read these results. Paint callers own their own runs.
export function measureWatermarkText(layer: WatermarkLayer, text: string) {
  if (text.length > 256 || layer.source === "signatureImage" ||
      isGraphicSource(layer.source) || isBrandImage(layer.source, text)) {
    return layoutWatermarkText(layer, text);
  }
  const key = JSON.stringify([
    fontMetricsRevision(), layer.source, text, layer.fontFamily, layer.fontWeight, layer.fontSize,
    layer.letterSpacing, layer.lineHeight, layer.textAlign, layer.textOptions,
  ]);
  const cached = measuredLabels.get(key);
  if (cached) return cached;
  const layout = layoutWatermarkText(layer, text);
  if (measuredLabels.size >= 512) measuredLabels.delete(measuredLabels.keys().next().value!);
  measuredLabels.set(key, layout);
  return layout;
}

// WebKit can return the advance box for actualBoundingBoxLeft/Right.
// Sample the same glyphs we paint, including the actual side bearings.
function inkBounds(font: string, text: string, metrics: TextMetrics, scale: number): InkBounds {
  const key = JSON.stringify([fontMetricsRevision(), font, text, scale]);
  const cached = inkCache.get(key);
  if (cached) return cached;
  const fallback = {
    left: -metrics.actualBoundingBoxLeft,
    right: metrics.actualBoundingBoxRight,
    top: -metrics.actualBoundingBoxAscent,
    bottom: metrics.actualBoundingBoxDescent,
  };
  const origin = Math.ceil(Math.max(0, -fallback.left) / scale) + 2;
  const baseline = Math.ceil(-fallback.top / scale) + 2;
  const width = Math.ceil(Math.max(metrics.width, fallback.right) / scale) + origin + 2;
  const height = Math.ceil((fallback.bottom - fallback.top) / scale) + 4;
  if (!Number.isFinite(width * height) || width <= 0 || height <= 4) return fallback;
  probe ??= document.createElement("canvas");
  probeContext ??= probe.getContext("2d", { willReadFrequently: true });
  if (!probeContext) return fallback;
  // Tile long runs without breaking shaping or allocating a huge bitmap.
  const tileHeight = Math.min(height, 1024);
  const tileWidth = Math.min(width, 8192, Math.floor(2_000_000 / tileHeight));
  let x0 = Infinity,
    x1 = -1,
    y0 = Infinity,
    y1 = -1;
  for (let top = 0; top < height; top += tileHeight)
    for (let start = 0; start < width; start += tileWidth) {
      probe.width = Math.min(tileWidth, width - start);
      probe.height = Math.min(tileHeight, height - top);
      probeContext.font = font;
      probeContext.textBaseline = "alphabetic";
      probeContext.textAlign = "left";
      probeContext.fillStyle = "#fff";
      probeContext.scale(1 / scale, 1 / scale);
      probeContext.fillText(text, (origin - start) * scale, (baseline - top) * scale);
      const pixels = probeContext.getImageData(0, 0, probe.width, probe.height).data;
      for (let y = 0; y < probe.height; y++) {
        const row = y * probe.width * 4 + 3;
        let first = 0,
          last = probe.width - 1;
        while (first <= last && pixels[row + first * 4] <= 32) first++;
        if (first > last) continue;
        while (last > first && pixels[row + last * 4] <= 32) last--;
        x0 = Math.min(x0, start + first);
        x1 = Math.max(x1, start + last);
        y0 = Math.min(y0, top + y);
        y1 = Math.max(y1, top + y);
      }
    }
  const result =
    x1 < 0
      ? fallback
      : {
          left: (x0 - origin) * scale,
          right: (x1 + 1 - origin) * scale,
          top: (y0 - baseline) * scale,
          bottom: (y1 + 1 - baseline) * scale,
        };
  if (inkCache.size >= 1024) inkCache.delete(inkCache.keys().next().value!);
  inkCache.set(key, result);
  return result;
}

/** Center actual glyph ink in each line, independently of a fallback face's ascent. */
export function layoutWatermarkText(
  layer: Pick<WatermarkLayer, "fontFamily" | "fontSize" | "fontWeight"> &
    Partial<
      Pick<
        WatermarkLayer,
        | "source"
        | "textOptions"
        | "letterSpacing"
        | "lineHeight"
        | "textAlign"
        | "shapeOptions"
        | "paletteOptions"
        | "markOptions"
        | "brandOptions"
      >
    >,
  original: string,
): WatermarkTextLayout {
  if (layer.source && isGraphicSource(layer.source)) {
    const dims = graphicLayerDimensions(
      layer as Pick<
        WatermarkLayer,
        "source" | "shapeOptions" | "paletteOptions" | "markOptions" | "brandOptions"
      >,
    );
    return {
      width: dims.width,
      height: dims.height,
      runs: [],
      text: "",
      fontSize: layer.fontSize,
      overflow: false,
    };
  }
  let text = original.replace(/\r\n?/g, "\n");
  if (!text.trim())
    return { width: 0, height: 0, runs: [], text: "", fontSize: layer.fontSize, overflow: false };
  if (isBrandImage(layer.source, text)) {
    const size = signatureDimensions(text);
    if (!size) throw Error("标识图片无效");
    return {
      ...markSize(layer.brandOptions, size),
      runs: [],
      text,
      fontSize: layer.fontSize,
      overflow: false,
    };
  }
  if (layer.source === "signatureImage")
    return { ...signatureLayout(layer.fontSize, text), text, fontSize: layer.fontSize, overflow: false };
  // Prefer a single supported glyph for a decomposed accent. This only
  // changes the display string and the frozen copy, never the project.
  if (/[\u0300-\u036f]/u.test(text)) {
    const composed = text.normalize("NFC");
    if (!missingFontCharacters(layer.fontFamily, composed).length) text = composed;
  }
  context ??= document.createElement("canvas").getContext("2d");
  if (!context) throw new Error("无法测量水印文字");
  context.textBaseline = "alphabetic";
  context.textAlign = "left";
  // Measure at a fixed em size so the fit pass and the paint pass use
  // identical advances, including kerning, ligatures and italic overhang.
  const ctx = context;
  const em = 1024;
  const spacing = layer.letterSpacing ?? 0;
  const tracking = Math.abs(spacing) < 1e-6 ? 0 : spacing;
  const lineHeight = layer.lineHeight ?? 1;
  let inkHeight = 0;
  function lineLayout(line: string, paint?: { size: number; index: number }) {
    const scale = em / (paint?.size ?? layer.fontSize);
    let cursor = 0,
      left = 0,
      right = 0;
    let previousFace = "";
    const runs: WatermarkTextRun[] = [];
    const segments = previewFontRuns(layer.fontFamily, line);
    const mixed = segments.some((run) => run.family !== segments[0].family);
    for (const run of segments) {
      const font = `${layer.fontWeight} ${em}px ${previewFontFamily(run.family)}`;
      ctx.font = font;
      const start = runs.length;
      let advance = 0,
        minX = Infinity,
        maxX = -Infinity,
        top = Infinity,
        bottom = -Infinity;
      // Shape words independently. Canvas and native otherwise disagree
      // about kerning at space boundaries. Keep the run's shared baseline.
      const individual = !!tracking || /[\u0300-\u036f]/u.test(run.text);
      const parts = individual ? run.text : (run.text.match(/ +|[^ ]+/gu) ?? []);
      for (const part of parts) {
        const metrics = ctx.measureText(part);
        if (part.trim()) {
          // Stable measurements in em units across both sizing passes.
          const precise = mixed || individual;
          const ink = precise || paint ? inkBounds(font, part, metrics, precise ? em / 256 : scale) : null;
          minX = Math.min(minX, advance + (precise && ink ? ink.left : -metrics.actualBoundingBoxLeft));
          maxX = Math.max(maxX, advance + (precise && ink ? ink.right : metrics.actualBoundingBoxRight));
          if (ink) {
            top = Math.min(top, ink.top);
            bottom = Math.max(bottom, ink.bottom);
          }
        }
        // Spaces contribute advance but have no independently drawable ink.
        if (paint && part.trim()) runs.push({ text: part, font, scale, x: advance / scale, baseline: 0 });
        advance += metrics.width + tracking * em;
      }
      if (minX !== Infinity) {
        if (previousFace && previousFace !== run.family) cursor = Math.max(cursor, right + 0.06 * em - minX);
        left = Math.min(left, cursor + minX);
        right = Math.max(right, cursor + maxX);
        previousFace = run.family;
      }
      if (paint) {
        const middle = top === Infinity ? 0 : (top + bottom) / (2 * scale);
        if (top !== Infinity) inkHeight = Math.max(inkHeight, (bottom - top) / scale);
        for (let i = start; i < runs.length; i++) {
          runs[i].x += cursor / scale;
          runs[i].baseline = (paint.index + 0.5) * lineHeight * paint.size - middle;
        }
      }
      cursor += advance;
    }
    return {
      width: (Math.max(right, cursor - (line ? tracking * em : 0)) - left) / scale,
      left: left / scale,
      runs,
    };
  }

  const { lines, width, height, fontSize, overflow, overflowMessage } = fitTextBlock(
    text,
    layer,
    (line) => lineLayout(line).width,
  );
  const runs: WatermarkTextRun[] = [];
  lines.forEach((line, index) => {
    const entry = lineLayout(line, { size: fontSize, index });
    const extra = width - entry.width;
    const shift =
      (layer.textAlign === "center" ? extra / 2 : layer.textAlign === "right" ? extra : 0) - entry.left;
    for (const run of entry.runs) runs.push({ ...run, x: run.x + shift });
  });
  return {
    width,
    height,
    runs,
    inkHeight: inkHeight + (lines.length - 1) * lineHeight * fontSize,
    text: lines.join("\n"),
    fontSize,
    overflow,
    overflowMessage,
  };
}
