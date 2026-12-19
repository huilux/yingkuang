import { cropPixels } from "./photo-crop.ts";
import { inkCollisions } from "./ink-collisions.ts";
import {
  protectDotGaps,
  reserveOutputInk,
  fitDotFrames,
  fitPaletteCaptions,
  type OutputLayout,
} from "./output-layout.ts";
export type { OutputLayout } from "./output-layout.ts";
export { measureDocumentLayers, type TextSize } from "./layout-fit.ts";
import {
  isContentRow,
  isDistributionSeparator,
  membership,
  minimumGap,
  rangeParent,
  releaseEdge,
} from "./distribution-rules.ts";
export { isDistributionSeparator } from "./distribution-rules.ts";
import { orientedSize, shrinkLabels, measureDocumentLayers, type TextSize } from "./layout-fit.ts";
import { fitMarginText, fitMarginColumns, fitsMargin, marginTextIssues } from "./margin-text.ts";
import { calculateGeometry, layerPosition, resolveLayerText } from "./editor-model.ts";
import { isGraphicSource, isNonTextSource } from "./layer-graphics.ts";
import { isBrandImage } from "./brand-marks.ts";
import { isVisible } from "./canvas-camera.ts";
import { textFitMode } from "./text-options.ts";
import {
  arrangementAxis,
  arrangeSelection,
  canPositionAlongAxis,
  distributionMetrics,
  distributionReference,
  selectionLineAxis,
  unionBounds,
  type AlignReference,
  type ArrangeAction,
  type LayerPatch,
} from "./selection-model.ts";
import type {
  AlignmentRule,
  CanvasGeometry,
  DistributionRange,
  DistributionRule,
  EditorDocument,
  PhotoAsset,
  WatermarkLayer,
} from "./types";

function needsPixelFloor(doc: EditorDocument, photo: PhotoAsset) {
  const { width, height } = cropPixels(photo);
  const short = Math.min(width, height);
  return (
    short < 1000 &&
    doc.layers.some(
      (l) =>
        !isNonTextSource(l.source) && Math.min(l.fontSize, l.textOptions?.minFontSize ?? 8) * short < 1000,
    )
  );
}

export const hasLayoutRules = (document: EditorDocument, photo?: PhotoAsset) =>
  !!(
    (photo && needsPixelFloor(document, photo)) ||
    document.distributions?.length ||
    document.alignments?.length ||
    document.layers.some(
      (layer) => layer.shapeOptions?.fullWidth || layer.shapeOptions?.kind === "dot" || fitsMargin(layer),
    )
  );

// Rendering is a projection, never a second authoring pass. The only input
// missing in pre-span documents is the original extent of a free distribution.
// Capture it once, without copying fitted sizes, offsets, edges or hidden flags.
export function editableLayout(authored: EditorDocument, rendered: EditorDocument): EditorDocument {
  if (authored === rendered || !authored.distributions?.some((row) => !row.range && !row.free))
    return authored;
  const distributions = authored.distributions.map((row, i) => {
    const resolved = rendered.distributions?.[i];
    return !row.range && !row.free && resolved?.free
      ? { ...row, layerIds: [...resolved.layerIds], free: { ...resolved.free } }
      : row;
  });
  return { ...authored, distributions };
}

// Fit a row as a unit before computing advances. The printed fields stay
// independently editable, with their original relative type sizes intact.
function widthBudget(rule: AlignmentRule, doc: EditorDocument, geometry: CanvasGeometry) {
  if (!rule.maxWidthRatio || rule.reference === "selection") return;
  const rect = distributionReference(rule.reference, geometry, doc.regions);
  return (rect.width - 2 * (rule.inset ?? 0)) * rule.maxWidthRatio;
}

function spacingWidth(doc: EditorDocument, rule: AlignmentRule, ids: Set<string>) {
  if (rule.fitOnlyGap !== undefined) return Math.max(0, ids.size - 1) * rule.fitOnlyGap;
  let width = 0;
  for (const row of doc.distributions ?? []) {
    const gap = row.range?.gap ?? row.free?.gap;
    if (row.axis !== "x" || !gap) continue;
    const count = row.layerIds.filter((id) => ids.has(id)).length;
    width += Math.max(0, count - 1) * gap;
  }
  return width;
}

function fitRow(
  doc: EditorDocument,
  rule: AlignmentRule,
  photo: PhotoAsset,
  geometry: CanvasGeometry,
  measure: TextSize,
) {
  const limit = widthBudget(rule, doc, geometry);
  if (limit === undefined) return;
  const labels = [];
  const ids = new Set<string>();
  let fixed = 0;
  for (const layer of doc.layers) {
    if (!rule.layerIds.includes(layer.id) || !isVisible(layer, doc.regions)) continue;
    const text = resolveLayerText(layer, photo);
    if (!text.trim() && !isGraphicSource(layer.source)) continue;
    ids.add(layer.id);
    if (
      layer.shapeOptions &&
      layer.shapeOptions.kind !== "dot" &&
      rule.layerIds.length === 1 &&
      !layer.rotation &&
      !layer.shapeOptions.fullWidth
    ) {
      layer.shapeOptions.width = Math.max(1, Math.min(limit, layer.shapeOptions.width));
      return;
    }
    const palette = layer.paletteOptions;
    if (palette && rule.layerIds.length === 1) {
      const available = (limit - (palette.count - 1) * palette.gap) / palette.count;
      palette.swatchWidth = Math.min(palette.swatchWidth, Math.max(8, available));
      return;
    }
    const size = measure(layer, text);
    if (layer.rotation || isNonTextSource(layer.source) || isBrandImage(layer.source, text)) {
      fixed += orientedSize(layer, size).width;
    } else {
      // An individual width limit may already have reduced a long model
      // name. The row scale applies to that measured size, not its input.
      const measured = size.fontSize ?? layer.fontSize;
      const minimum =
        textFitMode(layer.textOptions) === "wrap"
          ? measured
          : Math.min(measured, layer.textOptions?.minFontSize ?? 8);
      labels.push({ layer, size: measured, extent: size.width, minimum });
    }
  }
  const available = limit - fixed - spacingWidth(doc, rule, ids);
  shrinkLabels(labels, available);
  // A subgroup can reserve more than its natural size. Charge only the
  // extra advance to neighbours. Locks affect editing, never rendering.
  for (const row of doc.distributions ?? []) {
    if (row.axis !== "x" || !row.sections || !row.layerIds.every((id) => rule.layerIds.includes(id)))
      continue;
    const boxes = measureDocumentLayers(doc, photo, measure, row.layerIds, geometry);
    const reserved = new Set<string>();
    const minGap = minimumGap(doc.layers.filter((l) => ids.has(l.id)));
    let excess = boxes.reduce((n, item) => n + item.bounds.width, 0) - limit + spacingWidth(doc, rule, ids);
    for (const section of row.sections) {
      const members = boxes.filter((item) => section.layerIds.includes(item.id));
      if (members.length < 2) continue;
      const target = distributionReference(section.reference, geometry, doc.regions).width * section.ratio;
      const inner = members.reduce((n, item) => n + item.bounds.width, 0);
      const gap = row.range?.gap ?? row.free?.gap ?? 0;
      excess += Math.max(minGap * (members.length - 1), target - inner) - gap * (members.length - 1);
      members.forEach((item) => reserved.add(item.id));
    }
    if (excess <= 0.05) continue;
    const rest = labels
      .filter((item) => !reserved.has(item.layer.id))
      .map((item) => {
        const size = measure(item.layer, resolveLayerText(item.layer, photo));
        return { ...item, extent: size.width, size: size.fontSize ?? item.layer.fontSize };
      });
    shrinkLabels(rest, rest.reduce((n, item) => n + item.extent, 0) - excess);
  }
}

function pruneDistributionSeparators(document: EditorDocument, photo: PhotoAsset) {
  for (const rule of document.distributions ?? []) {
    const entries = rule.layerIds
      .map((id) => document.layers.find((layer) => layer.id === id))
      .filter((layer): layer is WatermarkLayer => !!layer);
    if (!entries.some((layer) => !isDistributionSeparator(layer))) {
      for (const item of entries) item.visible = false;
      continue;
    }
    const active = entries.map((layer) => {
      const separator = isDistributionSeparator(layer);
      const visible = isVisible(layer, document.regions);
      return {
        layer,
        separator,
        active:
          visible && (separator || isGraphicSource(layer.source) || !!resolveLayerText(layer, photo).trim()),
      };
    });
    const hasContentAfter = new Array<boolean>(active.length).fill(false);
    let seenAfter = false;
    for (let i = active.length - 1; i >= 0; i--) {
      hasContentAfter[i] = seenAfter;
      if (!active[i].separator && active[i].active) seenAfter = true;
    }
    let lastWasContent = false;
    for (let i = 0; i < active.length; i++) {
      const item = active[i];
      if (!item.active) continue;
      if (!item.separator) {
        lastWasContent = true;
      } else if (lastWasContent && hasContentAfter[i]) {
        lastWasContent = false;
      } else {
        item.layer.visible = false;
      }
    }
  }
}

// A valid layer can still exceed the shared row budget after every label
// reaches its minimum. Check the actual layout before freezing the export.
export function layoutIssues(
  doc: EditorDocument,
  photo: PhotoAsset,
  measure: TextSize,
  output?: OutputLayout,
  nativePairs?: [string, string][],
) {
  const sizes = new Map<WatermarkLayer, ReturnType<TextSize>>();
  const measured: TextSize = (layer, text) => {
    let size = sizes.get(layer);
    if (!size) {
      size = measure(layer, text);
      sizes.set(layer, size);
    }
    return size;
  };
  const issues = marginTextIssues(doc, photo, measured);
  const geometry = calculateGeometry(photo, doc);
  for (const rule of doc.alignments ?? []) {
    const limit = widthBudget(rule, doc, geometry);
    if (limit === undefined) continue;
    const row = measureDocumentLayers(doc, photo, measured, rule.layerIds, geometry);
    if (!row.length) continue;
    const members = new Set(row.map((item) => item.id));
    const width = row.reduce((sum, item) => sum + item.bounds.width, 0) + spacingWidth(doc, rule, members);
    if (width <= limit + 0.05) continue;
    const label = doc.layers.find((layer) => members.has(layer.id) && !isDistributionSeparator(layer));
    if (label)
      issues.push({
        layerId: label.id,
        message: `「${label.name}」所在行超出可用宽度，请缩短内容或减小字号、标识尺寸或间距`,
      });
  }
  const rows = (doc.distributions ?? []).filter((r) => isContentRow(doc, r));
  const managed = new Set([...rows, ...(doc.alignments ?? [])].flatMap((r) => r.layerIds));
  const boxes = measureDocumentLayers(
    doc,
    photo,
    measured,
    doc.layers.filter((l) => l.opacity > 0).map((l) => l.id),
    geometry,
  );
  const layers = new Map(doc.layers.map((l) => [l.id, l]));
  const reported = new Set(issues.map((i) => i.layerId));
  const report = (id: string, detail: string) => {
    if (reported.has(id)) return;
    const l = layers.get(id);
    if (!l) return;
    issues.push({ layerId: id, message: "「" + l.name + "」" + detail + "，请调整位置、占用范围或字号" });
    reported.add(id);
  };
  for (const rule of rows) {
    const row = boxes.filter((item) => rule.layerIds.includes(item.id));
    const axis = rule.axis,
      size = axis === "x" ? "width" : "height";
    for (const { id, bounds: a } of row) {
      if (a[axis] < -0.1 || a[axis] + a[size] > geometry[size] + 0.1) report(id, "所在行超出画布");
    }
    const { matches } = membership(rule.layerIds);
    const budget = doc.alignments?.find((a) => a.maxWidthRatio && matches(a));
    const bounds = unionBounds(row);
    if (
      budget &&
      (rule.sections || (budget.fitOnlyGap === undefined && rule.range?.gap === undefined)) &&
      bounds &&
      bounds.width > (widthBudget(budget, doc, geometry) ?? Infinity) + 0.1
    )
      report(row[0].id, "所在行超出可用宽度");
  }
  for (const [left, right] of inkCollisions(
    doc,
    photo,
    measured,
    geometry,
    boxes,
    managed,
    output?.width,
    nativePairs,
  )) {
    report(left.id, "与「" + right.name + "」重叠");
  }
  return issues;
}

export function resolveDocumentLayout(
  source: EditorDocument,
  photo: PhotoAsset,
  measure: TextSize,
  output?: OutputLayout,
): EditorDocument {
  if (!output && !hasLayoutRules(source, photo)) return source;
  const result = structuredClone(source);
  const geometry = calculateGeometry(photo, result);
  for (const rule of result.distributions ?? []) {
    // Legacy free distributions stored selection order, not spatial order.
    if (rule.range || rule.free || rule.sections || rule.offsets) continue;
    const center = (id: string) =>
      layerPosition(result.layers.find((l) => l.id === id)!, geometry)[rule.axis];
    rule.layerIds.sort((a, b) => center(a) - center(b));
  }
  pruneDistributionSeparators(result, photo);
  const pixel = reserveOutputInk(result, photo, geometry, output);
  for (const layer of result.layers) {
    if (layer.shapeOptions?.fullWidth) layer.shapeOptions.width = geometry.width;
  }
  for (const rule of result.alignments ?? []) fitRow(result, rule, photo, geometry, measure);
  fitMarginColumns(result, photo, measure, geometry);
  placeLayers(source, result, photo, measure, geometry);
  // Shrinking changes line extents. Recompute positions from the same
  // anchors, never from the previous pass's shifted selection edges.
  for (let pass = 0; pass < 8 && fitMarginText(result, photo, measure); pass++) {
    placeLayers(source, result, photo, measure, geometry);
  }
  if (pixel) {
    protectDotGaps(result, photo, geometry, measure, pixel);
    fitPaletteCaptions(result, photo, geometry, measure, pixel);
    fitDotFrames(result, photo, geometry, measure, pixel);
  }
  return result;
}

function placeLayers(
  source: EditorDocument,
  result: EditorDocument,
  photo: PhotoAsset,
  measure: TextSize,
  geometry: CanvasGeometry,
) {
  const apply = (
    layerIds: string[],
    action: ArrangeAction,
    reference: AlignReference,
    distribution?: DistributionRule,
    inset = 0,
  ) => {
    const layers = result.layers.filter(
      (layer) => layerIds.includes(layer.id) && isVisible(layer, result.regions),
    );
    const measured = measureDocumentLayers(result, photo, measure, layerIds, geometry);
    const patches = arrangeSelection(
      action,
      reference,
      measured,
      layers,
      geometry,
      result.regions,
      distribution,
      inset,
    );
    for (const { id, patch } of patches) {
      Object.assign(result.layers.find((layer) => layer.id === id)!, patch);
    }
    return patches.length > 0;
  };
  for (const rule of result.alignments ?? []) {
    if (rule.fitOnlyGap !== undefined) continue;
    const axis = arrangementAxis(rule.action, rule.reference);
    result.layers.forEach((layer, i) => {
      if (rule.layerIds.includes(layer.id)) layer[axis] = source.layers[i][axis];
    });
  }
  for (const rule of result.distributions ?? []) {
    if (!rule.range && !rule.free) {
      const items = measureDocumentLayers(result, photo, measure, rule.layerIds, geometry);
      const bounds = unionBounds(items);
      if (bounds && items.length >= 2) {
        const dimension = rule.axis === "x" ? "width" : "height";
        rule.free = {
          anchor: (bounds[rule.axis] + bounds[dimension] / 2) / geometry[dimension],
          span: bounds[dimension] / geometry[dimension],
        };
      }
    }
    apply(rule.layerIds, rule.axis === "x" ? "distribute-x" : "distribute-y", "canvas", rule);
  }
  // Distribute first, then position the complete group using its current text.
  const positioned: AlignmentRule[] = [];
  // An edit or a partial batch copy can reorder the rules. Position each
  // independent row before a caption that reads that row's left edge.
  const rules = result.alignments ?? [];
  const ordered = rules.some((r) => r.alignStartTo)
    ? [...rules.filter((r) => !r.alignStartTo), ...rules.filter((r) => r.alignStartTo)]
    : rules;
  for (const rule of ordered) {
    if (rule.fitOnlyGap !== undefined) continue;
    // When an alignment spans several rows, the selected part of each row
    // follows its committed center. Distribution still determines internal
    // advances, but must not pull the first member back to the template.
    if (rule.reference !== "selection" && rule.layerIds.length > 1) {
      const axis = arrangementAxis(rule.action, rule.reference);
      for (const row of result.distributions ?? []) {
        if (row.axis !== axis || rule.layerIds.every((id) => row.layerIds.includes(id))) continue;
        const members = row.layerIds.filter((id) => rule.layerIds.includes(id));
        if (!members.length) continue;
        const items = measureDocumentLayers(result, photo, measure, members, geometry);
        if (!items.length) continue;
        const first = items[0];
        const initial = source.layers.find((l) => l.id === first.id)!;
        const delta = layerPosition(initial, geometry)[axis] - first.position[axis];
        for (const item of items) {
          const layer = result.layers.find((l) => l.id === item.id)!;
          const size = geometry.regions[layer.region][axis === "x" ? "width" : "height"];
          if (size >= 1) layer[axis] += delta / size;
        }
      }
    }
    let inset = rule.inset ?? 0;
    if (rule.alignStartTo && rule.reference !== "selection") {
      // The lower line and the suffix of the upper line form one column.
      // Reserve the wider line, including when some or all EXIF values vanish.
      const anchor = rule.alignStartTo;
      const upper = result.distributions?.find((row) => row.axis === "x" && row.layerIds.includes(anchor));
      const lower = unionBounds(measureDocumentLayers(result, photo, measure, rule.layerIds, geometry));
      if (upper && lower) {
        const ref = distributionReference(rule.reference, geometry, result.regions);
        const suffix = upper.layerIds.slice(upper.layerIds.indexOf(anchor));
        const upperItems = measureDocumentLayers(result, photo, measure, upper.layerIds, geometry);
        const column = unionBounds(upperItems.filter((item) => suffix.includes(item.id)));
        const right = ref.x + ref.width - inset;
        const row = unionBounds(upperItems);
        const start = column?.x ?? (row ? row.x + row.width + (upper.range?.gap ?? 0) : right);
        const delta = right - lower.width - start;
        if (delta < 0) {
          for (const item of upperItems) {
            const layer = result.layers.find((l) => l.id === item.id)!;
            const width = geometry.regions[layer.region].width;
            if (width >= 1) layer.x += delta / width;
          }
        } else inset += delta;
      }
    }
    if (apply(rule.layerIds, rule.action, rule.reference, undefined, inset)) positioned.push(rule);
  }
  // alignStartTo may have moved the upper row after its own alignment.
  // Store the final centers, including when some metadata fields are absent.
  for (const distribution of result.distributions ?? []) {
    const { axis, layerIds, range } = distribution;
    const origin = range ?? distribution.free;
    if (
      !origin ||
      !positioned.some(
        (rule) =>
          arrangementAxis(rule.action, rule.reference) === axis &&
          layerIds.every((id) => rule.layerIds.includes(id)),
      )
    )
      continue;
    const metrics = distributionMetrics(
      axis,
      range?.reference ?? "canvas",
      measureDocumentLayers(result, photo, measure, layerIds, geometry),
      geometry,
      result.regions,
    );
    const dimension = axis === "x" ? "width" : "height";
    if (metrics)
      origin.anchor =
        (metrics.bounds[axis] + metrics.bounds[dimension] / 2 - metrics.rect[axis]) / metrics.rect[dimension];
  }
  for (const row of result.distributions ?? []) {
    if (!row.offsets) continue;
    row.layerIds.forEach((id, i) => {
      const layer = result.layers.find((l) => l.id === id)!;
      // A missing field has no automatic position yet. Its offset is held
      // until it reappears, never accumulated on the placeholder center.
      if (
        !isVisible(layer, result.regions) ||
        (!isGraphicSource(layer.source) && !resolveLayerText(layer, photo).trim())
      )
        return;
      const size = geometry.regions[layer.region][row.axis === "x" ? "width" : "height"];
      if (size >= 1) layer[row.axis] += row.offsets![i] / size;
    });
  }
}

export function pruneLayoutRules(document: EditorDocument) {
  const ids = new Set(document.layers.map((l) => l.id));
  const present = (rule: { layerIds: string[] }) => rule.layerIds.every((id) => ids.has(id));
  // Deleting a field must not release the other labels or their separators.
  document.distributions = document.distributions?.filter((row) => {
    if (present(row)) return true;
    if (!isContentRow(document, row)) return false;
    if (row.offsets) row.offsets = row.offsets.filter((_, i) => ids.has(row.layerIds[i]));
    row.layerIds = row.layerIds.filter((id) => ids.has(id));
    if (row.sections) {
      row.sections = row.sections.filter((s) => present(s) && s.layerIds.length < row.layerIds.length);
      if (!row.sections.length) delete row.sections;
    }
    if (row.layerIds.length >= (row.range || row.free ? 2 : 3)) return true;
    for (const layer of document.layers) {
      if (row.layerIds.includes(layer.id) && isDistributionSeparator(layer)) layer.visible = false;
    }
    return false;
  });
  document.alignments = document.alignments?.filter((rule) => {
    if (present(rule)) return true;
    if (!rule.maxWidthRatio) return false;
    rule.layerIds = rule.layerIds.filter((id) => ids.has(id));
    return rule.layerIds.length > 0;
  });
  for (const rule of document.alignments ?? []) {
    if (rule.alignStartTo && !document.layers.some((l) => l.id === rule.alignStartTo))
      delete rule.alignStartTo;
  }
  if (!document.distributions?.length) delete document.distributions;
  if (!document.alignments?.length) delete document.alignments;
}

export function releaseLayoutRules(
  document: EditorDocument,
  patches: LayerPatch[],
  geometry?: CanvasGeometry,
  rendered?: EditorDocument,
  project?: (doc: EditorDocument) => EditorDocument,
) {
  const byId = new Map(patches.map(({ id, patch }) => [id, patch]));
  const deltas = (ids: string[], axis: "x" | "y") =>
    ids.map((id) => {
      const layer = (rendered ?? document).layers.find((item) => item.id === id);
      const patch = byId.get(id);
      if (!layer) return NaN;
      if (patch?.region !== undefined && patch.region !== layer.region) {
        if (!geometry || patch[axis] === undefined) return NaN;
        return layerPosition({ ...layer, ...patch }, geometry)[axis] - layerPosition(layer, geometry)[axis];
      }
      const size = geometry?.regions[layer.region][axis === "x" ? "width" : "height"] ?? 1;
      return patch?.[axis] === undefined ? 0 : (patch[axis]! - layer[axis]) * size;
    });
  const uniform = (values: number[]) => values.every((value) => Math.abs(value - values[0]) < 1e-7);
  const rows = document.distributions ?? [];
  const adjusted = new Set<string>();
  document.distributions = document.distributions?.filter((rule) => {
    const values = deltas(rule.layerIds, rule.axis);
    if (values.every((v) => Math.abs(v) < 1e-7)) return true;
    // Preserve the entire positioning graph for manual corrections to a
    // managed row, including independently pinned cells and linked captions.
    if (geometry && isContentRow(document, rule) && (rule.range || rule.free)) {
      // Keep the row's slot for each missing value and apply individual moves
      // after the automatic layout, so later EXIF edits can still reflow it.
      rule.offsets = values.map((v, i) => (rule.offsets?.[i] ?? 0) + (Number.isFinite(v) ? v : 0));
      if (rule.offsets.every((v) => Math.abs(v) < 1e-7)) delete rule.offsets;
      for (const id of rule.layerIds) adjusted.add(rule.axis + ":" + id);
      return true;
    }
    if (!uniform(values)) {
      // Free spacing is released on a single-member move. The other members
      // must stay where they were drawn, not revert to pre-distribution inputs.
      if (rendered) {
        for (const id of rule.layerIds) {
          const visible = rendered.layers.find((l) => l.id === id);
          const input = document.layers.find((l) => l.id === id);
          if (input && visible && isVisible(visible, rendered.regions)) input[rule.axis] = visible[rule.axis];
        }
      }
      return false;
    }
    const origin = rule.range ?? rule.free;
    if (origin && geometry && values[0]) {
      const rect = distributionReference(rule.range?.reference ?? "canvas", geometry, document.regions);
      const length = rect[rule.axis === "x" ? "width" : "height"];
      if (length <= 0) return false;
      origin.anchor += values[0] / length;
    }
    return true;
  });
  const moved = (rule: AlignmentRule) => {
    const axis = arrangementAxis(rule.action, rule.reference);
    const values = deltas(rule.layerIds, axis);
    return rule.reference === "selection"
      ? !uniform(values)
      : values.some((v, i) => !(Math.abs(v) < 1e-7) && !adjusted.has(axis + ":" + rule.layerIds[i]));
  };
  const shifted = new Set(
    document.alignments
      ?.filter((rule) => rule.fitOnlyGap === undefined && moved(rule))
      .flatMap((rule) => (arrangementAxis(rule.action, rule.reference) === "x" ? rule.layerIds : [])),
  );
  const detached = new Map<DistributionRule, Map<string, number>>();
  document.alignments = document.alignments?.filter((rule) => {
    if (rule.fitOnlyGap !== undefined) return true;
    const release = moved(rule) || !!(rule.alignStartTo && shifted.has(rule.alignStartTo));
    if (rendered && (release || rule.reference === "selection")) {
      // Moves arrive in displayed coordinates. Translate original anchors for
      // whole selections, or freeze the displayed positions when splitting.
      const axis = arrangementAxis(rule.action, rule.reference);
      if (release && project) {
        // A cross-row alignment may have been positioning just one cell.
        // Releasing it must not snap that cell back to the old row anchor.
        for (const row of document.distributions ?? []) {
          if (
            row.axis !== axis ||
            !isContentRow(document, row) ||
            (rule.reference !== "selection" && rule.layerIds.every((id) => row.layerIds.includes(id)))
          )
            continue;
          for (const id of row.layerIds) {
            if (!rule.layerIds.includes(id)) continue;
            const display = rendered.layers.find((l) => l.id === id)!;
            if (!isVisible(display, rendered.regions)) continue;
            const targets = detached.get(row) ?? new Map<string, number>();
            targets.set(id, byId.get(id)?.[axis] ?? display[axis]);
            detached.set(row, targets);
          }
        }
      }
      for (const id of rule.layerIds) {
        const input = document.layers.find((l) => l.id === id)!;
        const display = rendered.layers.find((l) => l.id === id)!;
        const patch = byId.get(id);
        if (release) input[axis] = display[axis];
        else if (patch?.[axis] !== undefined) patch[axis] += input[axis] - display[axis];
      }
    }
    return !release || releaseEdge(rule, rows);
  });
  // The correction is already stored on the row. Writing its visual center
  // back as another input would double the move for multi-row alignments.
  for (const { id, patch } of patches) {
    const layer = document.layers.find((l) => l.id === id);
    if (!layer || (patch.region !== undefined && patch.region !== layer.region)) continue;
    for (const axis of ["x", "y"] as const)
      if (adjusted.has(axis + ":" + id) && patch[axis] !== undefined) patch[axis] = layer[axis];
  }
  pruneLayoutRules(document);
  if (detached.size && geometry && project) rebaseRows(document, geometry, project, detached);
}

// Keep only the correction between the requested visual positions and the
// new automatic layout. The next render will apply each correction once.
function rebaseRows(
  document: EditorDocument,
  geometry: CanvasGeometry,
  project: (doc: EditorDocument) => EditorDocument,
  detached: Map<DistributionRule, Map<string, number>>,
) {
  const projected = project(document);
  for (const [row, targets] of detached) {
    const offsets = row.layerIds.map((id, i) => {
      const target = targets.get(id);
      const previous = row.offsets?.[i] ?? 0;
      if (target === undefined) return previous;
      const placed = projected.layers.find((l) => l.id === id)!;
      const length = geometry.regions[placed.region][row.axis === "x" ? "width" : "height"];
      return previous + (target - placed[row.axis]) * length;
    });
    if (offsets.some((v) => Math.abs(v) > 1e-7)) row.offsets = offsets;
    else delete row.offsets;
  }
}

// When a shared alignment is detached, preserve its other members and
// the actual centers of their rows. Call only on a writable draft.
export function retainDisplayedAnchors(
  draft: EditorDocument,
  rendered: EditorDocument,
  axis: DistributionRule["axis"],
  selected: Set<string>,
  affected: Set<string>,
) {
  for (const layer of draft.layers) {
    if (!affected.has(layer.id) || selected.has(layer.id)) continue;
    const prev = rendered.layers.find((l) => l.id === layer.id);
    if (prev && isVisible(prev, rendered.regions)) layer[axis] = prev[axis];
  }
  for (const row of draft.distributions ?? []) {
    if (row.axis !== axis || !row.layerIds.some((id) => affected.has(id) || selected.has(id))) continue;
    const { matches } = membership(row.layerIds);
    const current = rendered.distributions?.find((r) => r.axis === axis && matches(r));
    const origin = row.range ?? row.free;
    const actual = current?.range ?? current?.free;
    if (origin && actual) origin.anchor = actual.anchor;
  }
}

// A cross-row alignment can be positioning only part of a row. Preserve
// those cells as corrections relative to the newly projected row.
export function retainRowPositions(
  draft: EditorDocument,
  rendered: EditorDocument,
  axis: DistributionRule["axis"],
  affected: Set<string>,
  geometry: CanvasGeometry,
  project: (doc: EditorDocument) => EditorDocument,
  requested = new Map<string, number | undefined>(),
) {
  const targets = new Map<DistributionRule, Map<string, number>>();
  for (const row of draft.distributions ?? []) {
    if (row.axis !== axis || !isContentRow(draft, row)) continue;
    const centers = new Map<string, number>();
    for (const id of row.layerIds) {
      if (!requested.has(id) && !affected.has(id)) continue;
      const prev = rendered.layers.find((l) => l.id === id);
      if (prev && isVisible(prev, rendered.regions)) centers.set(id, requested.get(id) ?? prev[axis]);
    }
    if (centers.size) targets.set(row, centers);
  }
  if (targets.size) rebaseRows(draft, geometry, project, targets);
}

function retainRowAlignments(
  document: EditorDocument,
  alignments: AlignmentRule[],
  rows: DistributionRule[],
  axis: DistributionRule["axis"],
  ids: string[],
  parent?: DistributionRule,
) {
  const { selected, matches, overlaps } = membership(ids);
  const detached = new Set<string>();
  const matchesParent = parent && membership(parent.layerIds).matches;
  document.alignments = alignments.filter((rule) => {
    if (
      arrangementAxis(rule.action, rule.reference) !== axis ||
      !overlaps(rule) ||
      rule.fitOnlyGap !== undefined
    )
      return true;
    if (rule.reference !== "selection" && (matches(rule) || matchesParent?.(rule))) return true;
    for (const id of rule.layerIds) if (!selected.has(id)) detached.add(id);
    return releaseEdge(rule, rows);
  });
  return detached;
}

export function commitArrangement(
  document: EditorDocument,
  patches: LayerPatch[],
  action: ArrangeAction,
  reference: AlignReference,
  geometry: CanvasGeometry,
  rendered?: EditorDocument,
  project?: (doc: EditorDocument) => EditorDocument,
) {
  const rows = document.distributions ?? [];
  const alignments = document.alignments ?? [];
  const layerIds = patches.map(({ id }) => id);
  if (!layerIds.length) return;
  const { matches, overlaps, contains, selected } = membership(layerIds);
  const axis = arrangementAxis(action, reference);
  const sameAxis = (rule: AlignmentRule) => arrangementAxis(rule.action, rule.reference) === axis;
  const matched = alignments.find((rule) => sameAxis(rule) && matches(rule) && rule.fitOnlyGap === undefined);
  const adjusted = rows.some(
    (row) => row.axis === axis && row.offsets?.some((v, i) => v && selected.has(row.layerIds[i])),
  );
  if (matched?.action === action && matched.reference === reference && !adjusted) return;
  const distribute = action === "distribute-x" || action === "distribute-y";
  const parent = rows.find(
    (row) => row.axis === axis && overlaps(row) && !contains(row) && isContentRow(document, row),
  );
  const affected = new Set(
    alignments
      .filter((r) => sameAxis(r) && overlaps(r) && r.fitOnlyGap === undefined)
      .flatMap((r) => r.layerIds),
  );
  if (rendered) retainDisplayedAnchors(document, rendered, axis, selected, affected);
  // Corrections to manual drag patches must not replace the explicit target
  // positions from the inspector, e.g. selection center followed by 4/5.
  if (!parent || distribute) releaseLayoutRules(document, structuredClone(patches), geometry, rendered);
  for (const { id, patch } of patches)
    Object.assign(document.layers.find((layer) => layer.id === id)!, patch);
  for (const row of rows) {
    if ((parent && distribute) || row.axis !== axis || !overlaps(row) || !row.offsets) continue;
    row.offsets = row.offsets.map((v, i) => (selected.has(row.layerIds[i]) ? 0 : v));
    if (!row.offsets.some(Boolean)) delete row.offsets;
  }
  if (distribute) {
    const previous = rows.find((rule) => rule.axis === axis && matches(rule));
    if (!parent) {
      const next = previous ?? { axis, layerIds };
      document.distributions = [
        ...(document.distributions ?? []).filter((rule) => rule.axis !== axis || !overlaps(rule)),
        next,
      ];
    }
    retainRowAlignments(document, alignments, rows, axis, layerIds, parent);
  } else {
    const preserved = rows.filter(
      (rule) => rule.axis === axis && reference !== "selection" && contains(rule),
    );
    document.distributions = [...new Set([...(document.distributions ?? []), ...preserved])].filter(
      (rule) =>
        reference !== "selection" || rule.axis !== axis || !overlaps(rule) || isContentRow(document, rule),
    );
    const next: AlignmentRule = { action, reference, layerIds };
    const budget = alignments.find((rule) => rule.maxWidthRatio && matches(rule));
    if (
      ["left", "right", "center-x"].includes(action) &&
      reference !== "selection" &&
      budget?.maxWidthRatio
    ) {
      next.maxWidthRatio = budget.maxWidthRatio;
      if (reference === budget.reference && action === budget.action && budget.inset !== undefined)
        next.inset = budget.inset;
    }
    document.alignments = [
      ...alignments.filter((rule) => {
        if (!sameAxis(rule) || !overlaps(rule)) return true;
        if (matches(rule) && next.maxWidthRatio) return false;
        return releaseEdge(rule, rows);
      }),
      next,
    ];
  }
  pruneLayoutRules(document);
  if (rendered && project && !distribute && reference !== "selection") {
    const byId = new Map(patches.map((p) => [p.id, p.patch[axis]]));
    retainRowPositions(document, rendered, axis, affected, geometry, project, byId);
  }
}

export function setDistributionRange(
  document: EditorDocument,
  photo: PhotoAsset,
  layerIds: string[],
  axis: "x" | "y",
  setting: Pick<DistributionRange, "reference" | "ratio"> | null,
  measure: TextSize,
): boolean {
  const { selected: ids, matches, overlaps } = membership(layerIds);
  const rows = document.distributions ?? [];
  const previous = rows.find((row) => row.axis === axis && matches(row));
  const section = rangeParent(document, layerIds, axis);
  const parent = section?.parent;
  const geometry = calculateGeometry(photo, document);
  const displayed = resolveDocumentLayout(document, photo, measure);
  const measured = measureDocumentLayers(displayed, photo, measure, layerIds, geometry);
  const dimension = axis === "x" ? "width" : "height";
  const pinned = new Set(
    parent?.layerIds.filter((id) => !ids.has(id) && document.layers.some((l) => l.id === id && l.locked)),
  );
  const project = (doc: EditorDocument) => resolveDocumentLayout(doc, photo, measure);
  if (!setting) {
    if (parent?.sections?.some(matches)) {
      parent.sections = parent.sections.filter((section) => !matches(section));
      if (!parent.sections.length) delete parent.sections;
    } else if (previous?.range) {
      const bounds = unionBounds(measured);
      const content = isContentRow(document, previous);
      if (previous.layerIds.length < 3 && !content)
        document.distributions = rows.filter((row) => row !== previous);
      else {
        const ref = distributionReference(previous.range.reference, geometry, document.regions);
        const anchor =
          displayed.distributions?.find((r) => r.axis === axis && matches(r))?.range?.anchor ??
          previous.range.anchor;
        const center = ref[axis] + anchor * ref[dimension];
        const unadjusted = previous.offsets
          ? unionBounds(
              measured.map((item) => ({
                bounds: {
                  ...item.bounds,
                  [axis]: item.bounds[axis] - previous.offsets![previous.layerIds.indexOf(item.id)],
                },
              })),
            )
          : bounds;
        const span = unadjusted?.[dimension] ?? ref[dimension] * previous.range.ratio;
        previous.free = {
          anchor: center / geometry[dimension],
          span: Math.max(1, span) / geometry[dimension],
          ...(previous.range.gap !== undefined ? { gap: previous.range.gap } : {}),
        };
        delete previous.range;
      }
    } else return false;
    pruneLayoutRules(document);
    if (pinned.size) retainRowPositions(document, displayed, axis, pinned, geometry, project);
    return true;
  }
  if (!Number.isFinite(setting.ratio) || setting.ratio <= 0 || setting.ratio > 1) return false;
  const layers = document.layers.filter((layer) => ids.has(layer.id));
  if (
    measured.length !== ids.size ||
    selectionLineAxis(measured) !== axis ||
    !canPositionAlongAxis(axis, layers, geometry)
  )
    return false;
  const metrics = distributionMetrics(axis, setting.reference, measured, geometry, document.regions);
  if (!metrics) return false;
  if (parent) {
    if (!section.valid) return false;
    const { order } = section;
    parent.sections = [
      ...(parent.sections ?? []).filter((section) => !overlaps(section)),
      { ...setting, layerIds: order },
    ];
    if (parent.offsets) parent.offsets = parent.offsets.map((v, i) => (ids.has(parent.layerIds[i]) ? 0 : v));
  } else {
    const order =
      previous?.layerIds ??
      [...measured].sort((a, b) => a.position[axis] - b.position[axis]).map((item) => item.id);
    // A range edit equalizes the gaps. Preserve the translated midpoint
    // instead of silently restoring the center from before a group move.
    const visibleCenter = metrics.bounds[axis] + metrics.bounds[dimension] / 2;
    const anchor =
      previous?.range?.reference === setting.reference && !previous.offsets
        ? previous.range.anchor
        : (visibleCenter - metrics.rect[axis]) / metrics.rect[dimension];
    const range = { ...setting, anchor };
    document.distributions = [
      ...rows.filter((rule) => rule.axis !== axis || !overlaps(rule)),
      { axis, layerIds: order, range },
    ];
  }
  const detached = retainRowAlignments(document, document.alignments ?? [], rows, axis, layerIds, parent);
  pruneLayoutRules(document);
  // Splitting a composite alignment shifts other rows even when they
  // have no layer in the edited range. Keep their visible anchors.
  if (detached.size) retainDisplayedAnchors(document, displayed, axis, new Set(), detached);
  for (const id of pinned) detached.add(id);
  if (detached.size) retainRowPositions(document, displayed, axis, detached, geometry, project);
  // This is an explicit range edit. Store the selected centers so that even
  // a two-item free selection can be released without changing its position.
  const placed = resolveDocumentLayout(document, photo, measure);
  if (previous?.offsets && !parent) {
    const current = unionBounds(measureDocumentLayers(placed, photo, measure, layerIds, geometry));
    const row = document.distributions?.find((r) => r.axis === axis && matches(r));
    if (row && current) {
      const shift =
        metrics.bounds[axis] + metrics.bounds[dimension] / 2 - current[axis] - current[dimension] / 2;
      if (Math.abs(shift) > 1e-7) row.offsets = row.layerIds.map(() => shift);
    }
  }
  document.layers.forEach((l, i) => {
    if (ids.has(l.id)) l[axis] = placed.layers[i][axis];
  });
  return true;
}
