import { isBrandImage } from "./brand-marks.ts";
import { cropPixels } from "./photo-crop.ts";
import { isVisible } from "./canvas-camera.ts";
import { layerPosition, resolveLayerText } from "./editor-model.ts";
import { isNonTextSource } from "./layer-graphics.ts";
import { textFitMode } from "./text-options.ts";
import { arrangementAxis, unionBounds } from "./selection-model.ts";
import { measureDocumentLayers, type TextSize } from "./layout-fit.ts";
import type { EditorDocument, PhotoAsset, CanvasGeometry } from "./types";

const DOT_GAP_PX = 1.25;

export type OutputLayout = { width: number; dotDiameter?: number };

// A dot is painted at a physical minimum diameter. Give the fit and
// distribution passes the same dimensions as the final rasterizer, with
// room for independent rounding of glyph origins and circle centers.
export function reserveOutputInk(
  doc: EditorDocument,
  photo: PhotoAsset,
  geometry: CanvasGeometry,
  output?: OutputLayout,
) {
  const scale = output?.width
    ? output.width / geometry.width
    : cropPixels(photo).width / geometry.photo.width;
  if (!Number.isFinite(scale) || scale <= 0) return;
  // Native glyphs always occupy at least one output pixel per em. Apply
  // the same floor to the projected text and its shrink limits before
  // measuring independent labels, rows, columns and subsequent reflows.
  const pixel = Math.min(1000, 1 / scale);
  if (pixel > 1) {
    for (const layer of doc.layers) {
      if (
        isNonTextSource(layer.source) ||
        !isVisible(layer, doc.regions) ||
        isBrandImage(layer.source, resolveLayerText(layer, photo))
      )
        continue;
      layer.fontSize = Math.max(layer.fontSize, pixel);
      if (pixel > (layer.textOptions?.minFontSize ?? 8))
        layer.textOptions = { ...layer.textOptions, minFontSize: pixel };
    }
  }
  // An antialiased hairline can otherwise have no visible pixels on a very
  // small print. Keep its long axis, round ends and authored opacity intact.
  for (const layer of doc.layers) {
    const shape = layer.shapeOptions;
    if (shape?.kind !== "line" || !isVisible(layer, doc.regions)) continue;
    const thickness = shape.width < shape.height && !shape.fullWidth ? "width" : "height";
    shape[thickness] = Math.max(shape[thickness], 0.25 / scale);
  }
  const dots = doc.layers.filter((l) => l.shapeOptions?.kind === "dot" && isVisible(l, doc.regions));
  if (!dots.length) return;
  const diameter = (output?.dotDiameter ?? 2) / scale;
  const gap = DOT_GAP_PX / scale;
  for (const dot of dots) {
    const shape = dot.shapeOptions!;
    shape.height = shape.width = Math.max(shape.width, diameter);
  }
  for (const row of doc.distributions ?? []) {
    if (!dots.some((l) => row.layerIds.includes(l.id))) continue;
    const origin = row.range ?? row.free;
    if (origin?.gap !== undefined) origin.gap = Math.max(origin.gap, gap);
  }
  for (const rule of doc.alignments ?? []) {
    if (rule.fitOnlyGap !== undefined && dots.some((l) => rule.layerIds.includes(l.id)))
      rule.fitOnlyGap = Math.max(rule.fitOnlyGap, gap);
  }
  return 1 / scale;
}

// Keep the outline of a centered capsule clear of the inflated dots. Only
// consider a horizontal row centered exactly on its matching rounded frame.
export function fitDotFrames(
  doc: EditorDocument,
  photo: PhotoAsset,
  geometry: CanvasGeometry,
  measure: TextSize,
  pixel: number,
) {
  for (const layer of doc.layers) {
    const frame = layer.shapeOptions;
    if (
      !frame ||
      frame.kind !== "frame" ||
      layer.rotation ||
      frame.fullWidth ||
      !frame.cornerRadius ||
      frame.cornerRadius * 2 < frame.height ||
      !isVisible(layer, doc.regions)
    )
      continue;
    const center = layerPosition(layer, geometry);
    for (const row of doc.distributions ?? []) {
      if (
        row.axis !== "x" ||
        !doc.layers.some(
          (l) =>
            l.region === layer.region &&
            l.shapeOptions?.kind === "dot" &&
            row.layerIds.includes(l.id) &&
            isVisible(l, doc.regions),
        )
      )
        continue;
      const bounds = unionBounds(measureDocumentLayers(doc, photo, measure, row.layerIds, geometry));
      if (
        !bounds ||
        Math.abs(bounds.x + bounds.width / 2 - center.x) > 0.01 ||
        Math.abs(bounds.y + bounds.height / 2 - center.y) > 0.01
      )
        continue;
      const pad = 2 * Math.max(pixel * 1.5, frame.strokeWidth ?? 2);
      frame.height = Math.min(2000, Math.max(frame.height, bounds.height + pad));
      frame.width = Math.min(2000, Math.max(frame.width, bounds.width + frame.height));
      frame.cornerRadius = Math.min(200, frame.height / 2);
    }
  }
}

// A centered caption between a palette and a row of metadata can lose
// its line clearance to the output pixel floor. Only fit shrinkable captions
// at their authored centers. Never move a manually aligned column.
export function fitPaletteCaptions(
  doc: EditorDocument,
  photo: PhotoAsset,
  geometry: CanvasGeometry,
  measure: TextSize,
  pixel: number,
) {
  for (const strip of doc.layers) {
    if (
      strip.source !== "paletteStrip" ||
      strip.rotation ||
      strip.region === "canvas" ||
      !isVisible(strip, doc.regions)
    )
      continue;
    const area = geometry.regions[strip.region];
    const stripBottom = strip.y * area.height + measure(strip, "").height / 2;
    for (const title of doc.layers) {
      if (
        title.region !== strip.region ||
        title.rotation ||
        Math.abs(title.x - strip.x) > 0.001 ||
        !isVisible(title, doc.regions) ||
        !title.textOptions?.maxWidth ||
        textFitMode(title.textOptions) !== "shrink" ||
        isNonTextSource(title.source)
      )
        continue;
      const y = title.y * area.height;
      if (
        y <= stripBottom ||
        doc.alignments?.some(
          (r) => r.layerIds.includes(title.id) && arrangementAxis(r.action, r.reference) === "y",
        )
      )
        continue;
      const dots = doc.layers.filter(
        (l) =>
          l.region === title.region &&
          l.y > title.y &&
          l.shapeOptions?.kind === "dot" &&
          isVisible(l, doc.regions),
      );
      if (!dots.length) continue;
      const bottom = Math.min(...dots.map((l) => l.y * area.height - l.shapeOptions!.height / 2));
      const available = 2 * (Math.min(y - stripBottom, bottom - y) - pixel * DOT_GAP_PX);
      const size = measure(title, resolveLayerText(title, photo));
      if (size.height <= available || !size.height) continue;
      const fontSize = size.fontSize ?? title.fontSize;
      title.fontSize = Math.min(
        fontSize,
        Math.max(pixel, title.textOptions.minFontSize ?? 8, (fontSize * available) / size.height),
      );
    }
  }
}

// Offsets are authoring inputs. Constrain the printed center only, after
// applying them and before checking the outline and the final ink.
export function protectDotGaps(
  doc: EditorDocument,
  photo: PhotoAsset,
  geometry: CanvasGeometry,
  measure: TextSize,
  pixel: number,
) {
  for (const row of doc.distributions ?? []) {
    if (!row.offsets) continue;
    const boxes = measureDocumentLayers(doc, photo, measure, row.layerIds, geometry);
    const byId = new Map(boxes.map((b) => [b.id, b]));
    const items = row.layerIds.flatMap((id) => byId.get(id) ?? []);
    const axis = row.axis,
      dim = axis === "x" ? "width" : "height";
    for (let i = 1; i + 1 < items.length; i++) {
      const item = items[i],
        dot = doc.layers.find((l) => l.id === item.id)!;
      if (dot.shapeOptions?.kind !== "dot") continue;
      const a = items[i - 1].bounds,
        b = items[i + 1].bounds;
      const radius = item.bounds[dim] / 2,
        space = radius + pixel * DOT_GAP_PX;
      const left = a[axis] + a[dim] + space,
        right = b[axis] - space;
      const length = geometry.regions[dot.region][dim];
      if (length < 1 || left > right + 0.0001) continue;
      const center = item.position[axis];
      dot[axis] += (Math.max(left, Math.min(center, right)) - center) / length;
    }
  }
}
