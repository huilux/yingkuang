import { resolveLayerText } from "./editor-model.ts";
import { isDistributionSeparator } from "./distribution-rules.ts";
import {
  effectiveMarkOptions,
  effectiveShapeOptions,
  isGraphicSource,
  paintGraphicLayer,
} from "./layer-graphics.ts";
import { paintWatermarkText, type WatermarkTextLayout } from "./ink-paint.ts";
import { cropPixels } from "./photo-crop.ts";
import type { TextSize } from "./layout-fit.ts";
import type { MeasuredLayer } from "./selection-model.ts";
import type { CanvasGeometry, EditorDocument, PhotoAsset, WatermarkLayer } from "./types";

type Printed = MeasuredLayer & {
  layer: WatermarkLayer;
  layout: WatermarkTextLayout;
  shapeKind?: ReturnType<typeof effectiveShapeOptions>["kind"];
};
let context: CanvasRenderingContext2D | null | undefined;

function paintMask(
  ctx: CanvasRenderingContext2D,
  item: Printed,
  scale: number,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const { layout, layer, position } = item;
  const canvas = ctx.canvas;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.translate(position.x * scale - x, position.y * scale - y);
  ctx.scale(scale, scale);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  ctx.translate(-layout.width / 2, -layout.height / 2);
  ctx.globalAlpha = layer.opacity;
  if (isGraphicSource(layer.source)) paintGraphicLayer(ctx, layer, undefined, scale);
  else if (layout.runs?.length) paintWatermarkText(ctx, layout, layer.color);
  // Image marks can be transparent. Their decoded alpha is checked by
  // the native renderer instead of filling their entire rectangular box.
  ctx.restore();
  return ctx.getImageData(0, 0, w, h).data;
}

// The line box includes leading and advance space. Use it only as a broad
// phase, then intersect the actual ink in small tiles at the output scale.
function intersect(a: Printed, b: Printed, scale: number, canvasWidth: number, canvasHeight: number) {
  const left = Math.max(a.bounds.x, b.bounds.x),
    top = Math.max(a.bounds.y, b.bounds.y);
  const right = Math.min(a.bounds.x + a.bounds.width, b.bounds.x + b.bounds.width);
  const bottom = Math.min(a.bounds.y + a.bounds.height, b.bounds.y + b.bounds.height);
  // The offline catalog audit only supplies estimates. Do not mistake
  // the unpainted center of a frame for a solid plate there.
  if (typeof document === "undefined" || !a.layout.runs || !b.layout.runs) {
    const inside = (frame: Printed, subject: Printed) => {
      const s = frame.layer.shapeOptions;
      if (s?.kind !== "frame") return false;
      const sw = s.strokeWidth ?? 2,
        outer = frame.bounds,
        inner = subject.bounds;
      return (
        inner.x >= outer.x + sw &&
        inner.y >= outer.y + sw &&
        inner.x + inner.width <= outer.x + outer.width - sw &&
        inner.y + inner.height <= outer.y + outer.height - sw
      );
    };
    return right - left > 0.1 && bottom - top > 0.1 && !inside(a, b) && !inside(b, a);
  }
  if ((left - right) * scale > 1 || (top - bottom) * scale > 1) return false;
  context ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!context) return right - left > 0.1 && bottom - top > 0.1;
  const x0 = Math.max(0, Math.floor(left * scale) - 1),
    y0 = Math.max(0, Math.floor(top * scale) - 1);
  const x1 = Math.min(canvasWidth, Math.ceil(right * scale) + 1),
    y1 = Math.min(canvasHeight, Math.ceil(bottom * scale) + 1);
  const thresholdA = Math.max(1, 42 * a.layer.opacity),
    thresholdB = Math.max(1, 42 * b.layer.opacity);
  // A text or dot edge can shift by a raster column on each side when
  // the encoder rounds origins. Keep explicit crossings, but send thin
  // strips and isolated antialiasing samples for exact native confirmation.
  const graphics = Number(isGraphicSource(a.layer.source)) + Number(isGraphicSource(b.layer.source));
  const kinds = [a.shapeKind, b.shapeKind];
  const dotEdge = kinds.includes("dot") && (graphics === 1 || kinds.includes("line"));
  const uncertainty = graphics > 0 && !dotEdge ? 1 : 2;
  let contacts = 0;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (let y = y0; y < y1; y += 512)
    for (let x = x0; x < x1; x += 512) {
      const width = Math.min(512, x1 - x),
        height = Math.min(512, y1 - y);
      const first = paintMask(context, a, scale, x, y, width, height);
      const second = paintMask(context, b, scale, x, y, width, height);
      for (let i = 3; i < first.length; i += 4) {
        if (first[i] < thresholdA || second[i] < thresholdB) continue;
        if (graphics === 2 && !dotEdge && !kinds.includes("line")) return true;
        const index = (i - 3) / 4;
        const col = x + (index % width),
          row = y + Math.floor(index / width);
        minX = Math.min(minX, col);
        minY = Math.min(minY, row);
        maxX = Math.max(maxX, col);
        maxY = Math.max(maxY, row);
        if (++contacts >= 3 && maxX - minX >= uncertainty && maxY - minY >= uncertainty) return true;
      }
    }
  return false;
}

export function inkCollisions(
  doc: EditorDocument,
  photo: PhotoAsset,
  measure: TextSize,
  geometry: CanvasGeometry,
  boxes: MeasuredLayer[],
  managed: Set<string>,
  outputWidth?: number,
  nativePairs?: [string, string][],
) {
  const scale = outputWidth ? outputWidth / geometry.width : cropPixels(photo).width / geometry.photo.width;
  const candidates: Printed[] = [];
  for (const box of boxes) {
    const layer = doc.layers.find((l) => l.id === box.id)!;
    // Filled plates may sit under whole rows. Frames and lines have visible
    // edges, so only their painted strokes should participate.
    const shapeKind = layer.source === "shape" ? effectiveShapeOptions(layer).kind : undefined;
    if (shapeKind === "rect") continue;
    const layout = measure(layer, resolveLayerText(layer, photo)) as WatermarkTextLayout;
    const bounds = { ...box.bounds };
    if (layout.inkHeight && layout.inkHeight > layout.height) {
      const extra = layout.inkHeight - layout.height;
      if (layer.rotation) {
        bounds.x -= extra / 2;
        bounds.width += extra;
      } else {
        bounds.y -= extra / 2;
        bounds.height += extra;
      }
    }
    if (layer.source === "vectorMark") {
      // A primitive centered on the edge of the 100-unit view box paints
      // outside the placement rectangle. Match graphics::render_graphic_layer.
      const { primitives, width, height } = effectiveMarkOptions(layer);
      const stroke = Math.max(0, ...primitives.map((p) => p.strokeWidth ?? 0));
      const pad = (stroke * (width + height)) / 400;
      bounds.x -= pad;
      bounds.y -= pad;
      bounds.width += 2 * pad;
      bounds.height += 2 * pad;
    }
    candidates.push({ ...box, layer, layout, bounds, shapeKind });
  }
  const pairs: [WatermarkLayer, WatermarkLayer][] = [];
  for (const [i, a] of candidates.entries()) {
    for (let j = i + 1; j < candidates.length; j++) {
      const b = candidates[j],
        left = a.layer,
        right = b.layer;
      if (!managed.has(a.id) && !managed.has(b.id) && !left.groupId && !right.groupId) continue;
      if (
        isGraphicSource(left.source) &&
        isGraphicSource(right.source) &&
        !isDistributionSeparator(left) &&
        !isDistributionSeparator(right) &&
        left.groupId === right.groupId
      )
        continue;
      // The browser bounds are a shortcut for the editor only. Native glyph
      // advances or stroke extents can exceed them, especially for long runs.
      // Never discard a printable pair on the strength of that estimate.
      if (intersect(a, b, scale, Math.round(geometry.width * scale), Math.round(geometry.height * scale)))
        pairs.push([left, right]);
      else nativePairs?.push([left.id, right.id]);
    }
  }
  return pairs;
}
