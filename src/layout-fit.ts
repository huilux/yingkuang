import { isVisible } from "./canvas-camera.ts";
import { calculateGeometry, layerPosition, resolveLayerText } from "./editor-model.ts";
import { isGraphicSource } from "./layer-graphics.ts";
import type { WatermarkLayer, EditorDocument, PhotoAsset } from "./types";

export function orientedSize(layer: WatermarkLayer, { width, height }: { width: number; height: number }) {
  return layer.rotation ? { width: height, height: width } : { width, height };
}

type FitItem = { layer: WatermarkLayer; size: number; extent: number; minimum: number };

// Apply one scale factor to a row or column. Once a label reaches its floor,
// reserve its full minimum and divide the remaining space among the others.
// Never write these derived sizes to the editable document.
export function shrinkLabels(items: FitItem[], available: number) {
  let total = items.reduce((sum, item) => sum + item.extent, 0);
  if (total <= available + 0.01) return;
  const byFloor = items.sort((a, b) => b.minimum / b.size - a.minimum / a.size);
  for (const item of byFloor) {
    const scale = total > 0 ? Math.max(0, available) / total : 0;
    if (scale * item.size >= item.minimum) {
      item.layer.fontSize = item.size * scale;
    } else {
      item.layer.fontSize = item.minimum;
      available -= (item.extent * item.minimum) / item.size;
      total -= item.extent;
    }
  }
}

export type TextSize = (layer: WatermarkLayer, text: string) => { width: number; height: number; fontSize?: number };

export function measureDocumentLayers(
  document: EditorDocument,
  photo: PhotoAsset,
  measure: TextSize,
  layerIds: string[],
  geometry = calculateGeometry(photo, document),
) {
  return document.layers
    .filter(
      (layer) =>
        layerIds.includes(layer.id) &&
        isVisible(layer, document.regions) &&
        (isGraphicSource(layer.source) || !!resolveLayerText(layer, photo).trim()),
    )
    .map((layer) => {
      const size = measure(layer, resolveLayerText(layer, photo));
      const { width, height } = orientedSize(layer, size);
      const position = layerPosition(layer, geometry);
      return {
        id: layer.id,
        position,
        bounds: { x: position.x - width / 2, y: position.y - height / 2, width, height },
      };
    });
}
