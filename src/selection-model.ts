import type {
  AlignmentRule,
  CanvasGeometry,
  DistributionRange,
  DistributionRule,
  EditorDocument,
  Rect,
  WatermarkLayer,
} from "./types";
import { minimumGap } from "./distribution-rules.ts";
import { safeRect } from "./canvas-camera.ts";

export type LayerPatch = { id: string; patch: Partial<WatermarkLayer> };
export type Point = { x: number; y: number };
export type MeasuredLayer = { id: string; position: Point; bounds: Rect };
export type ArrangeAction = AlignmentRule["action"] | "distribute-x" | "distribute-y";
export type AlignReference = AlignmentRule["reference"];

export const alignmentFractions: Partial<Record<ArrangeAction, number>> = {
  "third-1": 1 / 3,
  "third-2": 2 / 3,
  "quarter-1": 1 / 4,
  "quarter-2": 2 / 4,
  "quarter-3": 3 / 4,
  "fifth-1": 1 / 5,
  "fifth-2": 2 / 5,
  "fifth-3": 3 / 5,
  "fifth-4": 4 / 5,
};

export function arrangementAxis(action: ArrangeAction, reference: AlignReference): "x" | "y" {
  if (alignmentFractions[action] !== undefined) return reference === "left" || reference === "right" ? "x" : "y";
  return ["left", "center-x", "right", "distribute-x"].includes(action) ? "x" : "y";
}

export function selectLayer(current: string[], id: string, extend = false, preserveGroup = false): string[] {
  if (!id) return [];
  if (extend) return current.includes(id) ? current.filter((value) => value !== id) : [...current, id];
  return preserveGroup && current.includes(id) ? current : [id];
}

export function unionBounds(items: { bounds: Rect }[]): Rect | null {
  if (!items.length) return null;
  const x = Math.min(...items.map((item) => item.bounds.x));
  const y = Math.min(...items.map((item) => item.bounds.y));
  return {
    x,
    y,
    width: Math.max(...items.map((item) => item.bounds.x + item.bounds.width)) - x,
    height: Math.max(...items.map((item) => item.bounds.y + item.bounds.height)) - y,
  };
}

/** A range edits spacing along an existing line; it never changes its direction. */
export function selectionLineAxis(measured: MeasuredLayer[]): "x" | "y" | null {
  if (
    measured.length < 2 ||
    measured.some(
      (item) =>
        !Number.isFinite(item.position.x) ||
        !Number.isFinite(item.position.y) ||
        item.bounds.width <= 0 ||
        item.bounds.height <= 0,
    )
  )
    return null;
  const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
  const tolerance = (dimension: "width" | "height") =>
    Math.min(2, Math.max(0.5, Math.min(...measured.map((item) => item.bounds[dimension])) * 0.1));
  const aligned = (axis: "x" | "y", dimension: "width" | "height") =>
    [
      measured.map((item) => item.position[axis]),
      measured.map((item) => item.bounds[axis]),
      measured.map((item) => item.bounds[axis] + item.bounds[dimension]),
    ].some((values) => spread(values) <= tolerance(dimension) + 1e-7);
  const row = aligned("y", "height") && spread(measured.map((item) => item.position.x)) > tolerance("width");
  const column = aligned("x", "width") && spread(measured.map((item) => item.position.y)) > tolerance("height");
  return row === column ? null : row ? "x" : "y";
}

export function canPositionAlongAxis(axis: "x" | "y", layers: WatermarkLayer[], geometry: CanvasGeometry): boolean {
  const dimension = axis === "x" ? "width" : "height";
  // positionPatch uses a minimum denominator of one world unit.
  return (
    layers.length > 0 &&
    layers.every((layer) => {
      const length = geometry.regions[layer.region][dimension];
      return Number.isFinite(length) && length >= 1;
    })
  );
}

// Region coordinates are relative, not a clipping constraint. As in the
// prototype, an element may cross its region while staying attached to it.
// Clamping each element independently would deform a multi-selection.
export function positionPatch(layer: WatermarkLayer, point: Point, geometry: CanvasGeometry): LayerPatch {
  const rect = geometry.regions[layer.region];
  return {
    id: layer.id,
    patch: { x: (point.x - rect.x) / Math.max(1, rect.width), y: (point.y - rect.y) / Math.max(1, rect.height) },
  };
}

export function moveSelection(layers: WatermarkLayer[], geometry: CanvasGeometry, delta: Point): LayerPatch[] {
  return layers.map((layer) => {
    const rect = geometry.regions[layer.region];
    // The other coordinate may be a projected alignment, not an editable anchor.
    const patch: LayerPatch["patch"] = {};
    if (Math.abs(delta.x) > 1e-9 && rect.width >= 1) patch.x = layer.x + delta.x / rect.width;
    if (Math.abs(delta.y) > 1e-9 && rect.height >= 1) patch.y = layer.y + delta.y / rect.height;
    return { id: layer.id, patch };
  });
}

export function distributionReference(
  reference: DistributionRange["reference"],
  geometry: CanvasGeometry,
  regions: EditorDocument["regions"],
): Rect {
  if (reference === "photo") return geometry.photo;
  if (reference === "canvas") return geometry.regions.canvas;
  return safeRect(geometry.regions[reference], regions[reference].safePadding);
}

export function distributionMetrics(
  axis: "x" | "y",
  reference: DistributionRange["reference"],
  measured: MeasuredLayer[],
  geometry: CanvasGeometry,
  regions: EditorDocument["regions"],
) {
  const bounds = unionBounds(measured),
    rect = distributionReference(reference, geometry, regions);
  const dimension = axis === "x" ? "width" : "height";
  if (
    !bounds ||
    rect[dimension] <= 0 ||
    (reference !== "canvas" && reference !== "photo" && !regions[reference].enabled)
  )
    return null;
  return {
    bounds,
    rect,
    ratio: bounds[dimension] / rect[dimension],
    minimumRatio: measured.reduce((sum, item) => sum + item.bounds[dimension], 0) / rect[dimension],
  };
}

export function arrangeSelection(
  action: ArrangeAction,
  reference: AlignReference,
  measured: MeasuredLayer[],
  layers: WatermarkLayer[],
  geometry: CanvasGeometry,
  regions?: EditorDocument["regions"],
  distribution?: DistributionRule,
  inset = 0,
): LayerPatch[] {
  const group = unionBounds(measured);
  if (!group) return [];
  const selected = new Map(layers.map((layer) => [layer.id, layer]));
  const axis = arrangementAxis(action, reference);
  if (
    !canPositionAlongAxis(
      axis,
      measured.map((item) => selected.get(item.id)!),
      geometry,
    )
  )
    return [];
  const patch = (item: MeasuredLayer, delta: number): LayerPatch => {
    const point = { ...item.position, [axis]: item.position[axis] + delta };
    const next = positionPatch(selected.get(item.id)!, point, geometry);
    return { id: item.id, patch: { [axis]: next.patch[axis]! } };
  };
  if (action === "distribute-x" || action === "distribute-y") {
    const range = distribution?.range;
    if (!distribution && measured.length < 3) return [];
    const dimension = axis === "x" ? "width" : "height";
    // Commit visual order once. A wider shutter must never overtake its separator.
    const sorted = [...measured].sort((a, b) =>
      distribution
        ? distribution.layerIds.indexOf(a.id) - distribution.layerIds.indexOf(b.id)
        : a.position[axis] - b.position[axis],
    );
    const total = sorted.reduce((sum, item) => sum + item.bounds[dimension], 0);
    let center = group[axis] + group[dimension] / 2;
    let target = group[dimension];
    if (range && regions) {
      const metrics = distributionMetrics(axis, range.reference, measured, geometry, regions);
      if (!metrics) return [];
      center = metrics.rect[axis] + metrics.rect[dimension] * range.anchor;
      target = metrics.rect[dimension] * range.ratio;
    } else if (distribution?.free) {
      center = distribution.free.anchor * geometry[dimension];
      target = distribution.free.span * geometry[dimension];
    }
    // Allocate the inside of each subgroup before computing the outer gaps.
    // Missing fields do not consume space, even if the group has a saved range.
    const gaps = new Array<number | undefined>(sorted.length - 1);
    let reserved = 0,
      remaining = gaps.length;
    const minimum = Math.max(distribution?.free?.gap ?? 0, minimumGap(sorted.map((item) => selected.get(item.id)!)));
    for (const section of distribution?.sections ?? []) {
      const members = sorted.filter((item) => section.layerIds.includes(item.id));
      if (!regions || members.length < 2) continue;
      const rect = distributionReference(section.reference, geometry, regions);
      const width = members.reduce((sum, item) => sum + item.bounds[dimension], 0);
      const gap = Math.max(minimum, (rect[dimension] * section.ratio - width) / (members.length - 1));
      const first = sorted.indexOf(members[0]);
      for (let i = first; i < first + members.length - 1; i++) gaps[i] = gap;
      reserved += gap * (members.length - 1);
      remaining -= members.length - 1;
    }
    const gap = range?.gap ?? (remaining ? Math.max(minimum, (target - total - reserved) / remaining) : 0);
    let cursor = center - (total + reserved + remaining * gap) / 2;
    return sorted.map((item, i) => {
      const delta = cursor - item.bounds[axis];
      cursor += item.bounds[dimension] + (gaps[i] ?? gap);
      return patch(item, delta);
    });
  }
  const rawRect =
    reference === "selection" ? group : reference === "photo" ? geometry.photo : geometry.regions[reference];
  const rect =
    regions && reference !== "selection" && reference !== "photo" && reference !== "canvas"
      ? safeRect(rawRect, regions[reference].safePadding)
      : rawRect;
  const division = alignmentFractions[action];
  const dimension = axis === "x" ? "width" : "height";
  const fraction =
    division ?? (action === "left" || action === "top" ? 0 : action === "right" || action === "bottom" ? 1 : 0.5);
  const anchor = division !== undefined ? 0.5 : fraction;
  const insetOffset = action === "right" || action === "bottom" ? -inset : inset;
  const target = rect[axis] + rect[dimension] * fraction + insetOffset;
  return measured.map((item) => {
    const origin = reference === "selection" ? item.bounds : group;
    const delta = target - origin[axis] - origin[dimension] * anchor;
    return patch(item, delta);
  });
}
