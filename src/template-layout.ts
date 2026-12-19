import { cloneDocument, photoOrientation, templateLayoutFor } from "./editor-model.ts";
import { pruneLayerGroups } from "./layer-groups.ts";
import { editableLayout, pruneLayoutRules, resolveDocumentLayout, type TextSize } from "./document-layout.ts";
import type { EditorDocument, PhotoAsset, TemplateRecord } from "./types";

export type TemplateOrientation = "landscape" | "portrait";
export type TemplateApplyMode = "full" | "frame" | "layers";

/** Apply a template in full, frame-only (preserving current layers), or layers-only (preserving current frame). */
export function applyTemplateMode(
  current: EditorDocument,
  template: TemplateRecord,
  photo: PhotoAsset,
  mode: TemplateApplyMode,
): EditorDocument {
  const rawIncoming = templateLayoutFor(template, photo);
  if (!rawIncoming) throw new Error(`模板“${template.name}”没有可用布局`);
  const incoming = cloneDocument(rawIncoming);
  if (mode === "full") return incoming;
  const base = cloneDocument(current);
  if (mode === "frame") {
    const previousRegions = base.regions;
    base.frame = incoming.frame;
    base.regions = incoming.regions;
    // Keep any margin region enabled if the user's preserved visible layers live there.
    for (const regionId of ["top", "bottom", "left", "right"] as const) {
      const needed = base.layers.some((layer) => layer.visible && layer.region === regionId);
      if (needed && !base.regions[regionId].enabled && previousRegions[regionId].enabled) {
        base.regions[regionId] = structuredClone(previousRegions[regionId]);
      }
    }
    return base;
  }
  // mode === "layers": keep user's frame aesthetics, replace layers & rules,
  // and enable any margin region required by visible incoming layers.
  base.layers = incoming.layers;
  if (incoming.distributions) base.distributions = incoming.distributions;
  else delete base.distributions;
  if (incoming.alignments) base.alignments = incoming.alignments;
  else delete base.alignments;
  for (const regionId of ["top", "bottom", "left", "right"] as const) {
    const needed = incoming.layers.some((layer) => layer.visible && layer.region === regionId);
    if (needed && !base.regions[regionId].enabled && incoming.regions[regionId].enabled) {
      base.regions[regionId] = structuredClone(incoming.regions[regionId]);
    }
  }
  pruneLayoutRules(base);
  pruneLayerGroups(base);
  return base;
}

/** Deterministically derive a harmonious opposite-orientation layout (landscape <-> portrait). */
export function deriveOppositeOrientationLayout(
  source: EditorDocument,
  targetOrientation: TemplateOrientation,
): EditorDocument {
  const derived = cloneDocument(source);
  const toPortrait = targetOrientation === "portrait";
  const widthRatio = toPortrait ? 1000 / 1500 : 1500 / 1000;
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
  const round2 = (value: number) => Math.round(value * 100) / 100;

  if (toPortrait) {
    if (derived.regions.bottom.enabled && derived.regions.bottom.extra > 18) {
      derived.regions.bottom.extra = round2(clamp(derived.regions.bottom.extra * 0.88, 6, 40));
    }
    if (derived.regions.top.enabled && derived.regions.top.extra > 14) {
      derived.regions.top.extra = round2(clamp(derived.regions.top.extra * 0.88, 4, 30));
    }
  }

  for (const layer of derived.layers) {
    if (layer.source === "shape" && layer.shapeOptions) {
      if (layer.shapeOptions.width > 320 && layer.shapeOptions.width > layer.shapeOptions.height * 2) {
        layer.shapeOptions.width = Math.round(clamp(layer.shapeOptions.width * widthRatio, 80, 1600));
      }
      if (layer.shapeOptions.height > 320 && layer.shapeOptions.height > layer.shapeOptions.width * 2) {
        layer.shapeOptions.height = Math.round(clamp(layer.shapeOptions.height / widthRatio, 80, 1600));
      }
    }
    if (layer.source === "paletteStrip" && layer.paletteOptions) {
      const p = layer.paletteOptions;
      const total = p.count * p.swatchWidth + Math.max(0, p.count - 1) * p.gap;
      if (toPortrait && total > 820) {
        const scale = 820 / total;
        p.swatchWidth = Math.round(clamp(p.swatchWidth * scale, 12, 200));
        p.gap = Math.round(clamp(p.gap * scale, 0, 60));
      }
    }
    if (layer.textOptions?.maxWidth !== undefined && layer.textOptions.maxWidth > 0) {
      if (toPortrait && layer.textOptions.maxWidth > 76) {
        layer.textOptions.maxWidth = round2(clamp(layer.textOptions.maxWidth * 0.85, 20, 92));
      } else if (!toPortrait && layer.textOptions.maxWidth < 75) {
        layer.textOptions.maxWidth = round2(clamp(layer.textOptions.maxWidth / 0.85, 20, 95));
      }
    }
  }

  pruneLayoutRules(derived);
  pruneLayerGroups(derived);
  return derived;
}

// Carry photo-specific edits across orientation changes instead of replacing
// the entire current composition with the other template layout.
export function reorientTemplateDocument(template: TemplateRecord | undefined, before: PhotoAsset, after: PhotoAsset, current: EditorDocument, measure: TextSize): EditorDocument {
  if (!template || photoOrientation(before) === photoOrientation(after)) return current;
  const source = template.layouts[photoOrientation(before)];
  const target = template.layouts[photoOrientation(after)];
  if (!source || !target) return current;
  // Compare both documents in the old photo's geometry and font metrics.
  // Resolved coordinates/anchors are layout results, not user edits.
  const rendered = resolveDocumentLayout(source, before, measure);
  const result = cloneDocument(target);
  // Older snapshots can contain the exact resolved layout, including
  // hidden separators, fitted swatches and calculated full-width rules.
  if (sameLayoutValue(rendered, current)) return result;
  const base = editableLayout(source, rendered);
  const localDocument = editableLayout(current, resolveDocumentLayout(current, before, measure));
  const edits = <T extends object>(original: T, local: T, destination: T) => {
    for (const key of new Set([...Object.keys(original), ...Object.keys(local)]) as Set<keyof T>) {
      if (sameLayoutValue(original[key], local[key])) continue;
      if (Object.prototype.hasOwnProperty.call(local, key)) destination[key] = structuredClone(local[key]);
      else delete destination[key];
    }
  };
  edits(base.frame, localDocument.frame, result.frame);
  for (const region of ["top", "bottom", "left", "right"] as const) edits(base.regions[region], localDocument.regions[region], result.regions[region]);
  result.layers = result.layers.filter(layer => !base.layers.some(old => old.id === layer.id) || localDocument.layers.some(local => local.id === layer.id));
  for (const local of localDocument.layers) {
    const original = base.layers.find(layer => layer.id === local.id);
    const destination = result.layers.find(layer => layer.id === local.id);
    if (!original || !destination) {
      if (!original || !sameLayoutValue(original, local)) {
        if(destination)Object.assign(destination,structuredClone(local));else result.layers.push(structuredClone(local));
      }
    } else edits(original, local, destination);
  }
  if (!sameLayoutValue(base.distributions, localDocument.distributions)) result.distributions = structuredClone(localDocument.distributions);
  if (!sameLayoutValue(base.alignments, localDocument.alignments)) result.alignments = structuredClone(localDocument.alignments);
  // An orientation may omit a layer that was added to the other layout.
  pruneLayoutRules(result);
  pruneLayerGroups(result);
  return result;
}

export function sameLayoutValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  // Re-resolving a saved layout can introduce sub-pixel floating-point noise.
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= 1e-9;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, index) => sameLayoutValue(value, b[index]));
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every(key => sameLayoutValue(left[key], right[key]));
}
