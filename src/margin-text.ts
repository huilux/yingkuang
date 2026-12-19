import { isVisible, safeRect } from "./canvas-camera.ts";
import { calculateGeometry, layerPosition, resolveLayerText } from "./editor-model.ts";
import { isNonTextSource } from "./layer-graphics.ts";
import { isBrandImage } from "./brand-marks.ts";
import { textFitMode } from "./text-options.ts";
import { orientedSize, shrinkLabels } from "./layout-fit.ts";
import { distributionReference } from "./selection-model.ts";
import type { TextSize } from "./document-layout.ts";
import type { CanvasGeometry, EditorDocument, PhotoAsset, WatermarkLayer } from "./types";

const clearance = 4;

// Only text with an explicit height constraint opts into fitting. Other
// visible text in the same margin occupies space but keeps its authored size.
export function fitsMargin(layer: WatermarkLayer) {
  return (
    !!layer.textOptions?.maxHeight &&
    layer.region !== "canvas" &&
    !layer.rotation &&
    !isNonTextSource(layer.source)
  );
}

// A fixed vertical range describes the outer edges, not the centers of
// the original unscaled labels. Reserve the gaps before distributing.
export function fitMarginColumns(
  doc: EditorDocument,
  photo: PhotoAsset,
  measure: TextSize,
  geometry: CanvasGeometry,
) {
  for (const { axis, range, layerIds } of doc.distributions ?? []) {
    if (axis !== "y" || !range || range.gap !== undefined) continue;
    const layers = doc.layers.filter((layer) => layerIds.includes(layer.id) && isVisible(layer, doc.regions));
    if (!layers.every(fitsMargin) || new Set(layers.map((layer) => layer.region)).size !== 1) continue;
    const items = layers.flatMap((layer) => {
      const text = resolveLayerText(layer, photo);
      if (!text.trim()) return [];
      const box = measure(layer, text);
      const size = box.fontSize ?? layer.fontSize;
      const minimum =
        textFitMode(layer.textOptions) === "shrink"
          ? Math.min(size, layer.textOptions?.minFontSize ?? 8)
          : size;
      return [{ layer, size, extent: box.height, minimum }];
    });
    const rect = distributionReference(range.reference, geometry, doc.regions);
    if (items.length > 1 && rect.height > 0)
      shrinkLabels(items, rect.height * range.ratio - clearance * (items.length - 1));
  }
}

function marginLimits(doc: EditorDocument, photo: PhotoAsset, measure: TextSize) {
  const regions = new Set(doc.layers.filter(fitsMargin).map((layer) => layer.region));
  if (!regions.size) return [];
  const geometry = calculateGeometry(photo, doc);
  const entries = doc.layers.flatMap((layer) => {
    if (!regions.has(layer.region) || !isVisible(layer, doc.regions) || isNonTextSource(layer.source))
      return [];
    const text = resolveLayerText(layer, photo);
    if (!text.trim() || isBrandImage(layer.source, text)) return [];
    const box = measure(layer, text);
    const size = box.fontSize ?? layer.fontSize;
    const shrink = fitsMargin(layer) && textFitMode(layer.textOptions) === "shrink";
    const minimum = shrink ? Math.min(size, layer.textOptions?.minFontSize ?? 8) : size;
    const { width, height } = orientedSize(layer, box);
    const { x, y } = layerPosition(layer, geometry);
    return [{ layer, x, y, width, height, size, minimum, floor: (height * minimum) / size }];
  });
  return entries
    .filter((a) => fitsMargin(a.layer))
    .map((a) => {
      const area = geometry.regions[a.layer.region];
      // Positions are user anchors. Leave a little ink clearance at each edge.
      const edge = Math.min(a.y - area.y, area.y + area.height - a.y);
      // Edge alignment uses the region's safe rectangle. Never ask an
      // aligned label for more clearance than the alignment itself provides.
      const padding = a.layer.region === "canvas" ? 0 : doc.regions[a.layer.region].safePadding;
      const inset = safeRect(area, padding).y - area.y;
      let available = 2 * (edge - Math.min(2, inset));
      for (const b of entries) {
        if (a === b || a.layer.region !== b.layer.region) continue;
        if (Math.abs(a.x - b.x) * 2 >= a.width + b.width) continue;
        // Share the vertical space proportionally, reserving the other
        // caption's minimum. A missing date never enters the calculation.
        const sum = 2 * (Math.abs(a.y - b.y) - clearance);
        if (sum >= a.height + b.height) continue;
        const share = (sum * a.height) / (a.height + b.height);
        available = Math.min(available, Math.max(a.floor, share), sum - b.floor);
      }
      return { ...a, available };
    });
}

// Operates on the layout clone only. editableLayout restores the authored size.
export function fitMarginText(doc: EditorDocument, photo: PhotoAsset, measure: TextSize) {
  let changed = false;
  for (const { layer, size, minimum, height, available } of marginLimits(doc, photo, measure)) {
    if (height <= available + 0.05 || minimum >= size || !height) continue;
    layer.fontSize = Math.max(minimum, (size * available) / height);
    changed = true;
  }
  return changed;
}

export function marginTextIssues(doc: EditorDocument, photo: PhotoAsset, measure: TextSize) {
  return marginLimits(doc, photo, measure)
    .filter((item) => item.height > item.available + 0.05)
    .map(({ layer }) => ({
      layerId: layer.id,
      message: `「${layer.name}」留白不足，请增加留白、拉开文字间距或减少行数`,
    }));
}
