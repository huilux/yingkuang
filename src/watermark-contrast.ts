import { calculateGeometry } from "./editor-model.ts";
import { measureDocumentLayers, type TextSize } from "./document-layout.ts";
import { hexColor } from "./photo-colors.ts";
import { isNonTextSource } from "./layer-graphics.ts";
import type { EditorDocument, PhotoAsset } from "./types";

function channels(hex: string) {
  const parsed = hexColor(hex);
  if (!parsed) return;
  return [1, 3, 5].map((i) => parseInt(parsed.slice(i, i + 2), 16) / 255);
}

function luminance(rgb: number[]) {
  const [r, g, b] = rgb.map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: number, b: number) {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

// A conservative editing hint for solid margins. A low-contrast signature can
// be intentional. Never change opacity, edit a lock or infer the color of a photo.
export function suggestWatermarkInk(design: EditorDocument, photo: PhotoAsset, measure: TextSize) {
  if (design.frame.type !== "solid") return;
  const bg = channels(design.frame.color);
  if (!bg) return;
  const base = luminance(bg);
  const white = "#FFFFFF",
    charcoal = "#161616";
  const color = ratio(1, base) > ratio(luminance(channels(charcoal)!), base) ? white : charcoal;
  const candidate = channels(color)!;
  const contrast = (ink: number[], alpha: number) =>
    ratio(luminance(ink.map((c, i) => bg[i] + (c - bg[i]) * alpha)), base);
  const lockedGroups = new Set(design.layers.filter((l) => l.locked && l.groupId).map((l) => l.groupId));
  const ids = design.layers
    .filter((layer) => {
      if (
        !layer.visible ||
        layer.locked ||
        (layer.groupId && lockedGroups.has(layer.groupId)) ||
        isNonTextSource(layer.source) ||
        layer.region === "canvas" ||
        !design.regions[layer.region].enabled ||
        layer.opacity <= 0
      )
        return false;
      const ink = channels(layer.color);
      return ink && contrast(ink, layer.opacity) < 2.2 && contrast(candidate, layer.opacity) >= 3;
    })
    .map((layer) => layer.id);
  if (!ids.length) return;
  const geometry = calculateGeometry(photo, design);
  const shadow = design.frame.shadow * 2;
  const rect = geometry.photo;
  const targets = measureDocumentLayers(design, photo, measure, ids, geometry)
    .filter(
      ({ bounds: { x, y, width, height } }) =>
        width > 0 &&
        height > 0 &&
        x >= 0 &&
        y >= 0 &&
        x + width <= geometry.width &&
        y + height <= geometry.height &&
        (x + width <= rect.x - shadow ||
          y + height <= rect.y - shadow ||
          x >= rect.x + rect.width + shadow ||
          y >= rect.y + rect.height + shadow),
    )
    .map((item) => item.id);
  if (!targets.length) return;
  return { color, label: color === white ? "白色" : "炭黑", targets };
}
