import type { AlignmentRule, DistributionRule, EditorDocument, WatermarkLayer } from "./types";

const SEPARATOR_TOKEN = /^[·•⋅‧∙/\\|—–\-]+$/u;

export function isDistributionSeparator(layer: WatermarkLayer): boolean {
  if (layer.source === "shape") {
    const shape = layer.shapeOptions;
    return shape?.kind === "dot" || (shape?.kind === "line" && !!shape.separator);
  }
  if (layer.source !== "custom" || layer.textOptions?.variables) return false;
  const text = layer.customValue.trim();
  return text.length > 0 && text.length <= 2 && SEPARATOR_TOKEN.test(text);
}

export function membership(ids: Iterable<string>) {
  const selected = new Set(ids);
  const contains = (rule: { layerIds: string[] }) => rule.layerIds.every((id) => selected.has(id));
  const matches = (rule: { layerIds: string[] }) => rule.layerIds.length === selected.size && contains(rule);
  const overlaps = (rule: { layerIds: string[] }) => rule.layerIds.some((id) => selected.has(id));
  return { selected, contains, matches, overlaps };
}

export function selectedRange(document: EditorDocument, ids: string[], axis: "x" | "y") {
  const { matches } = membership(ids);
  for (const row of document.distributions ?? []) {
    if (row.axis !== axis) continue;
    if (matches(row)) return row.range;
    const section = row.sections?.find(matches);
    if (section) return section;
  }
}

// A template row also controls shared sizing and which separators can appear.
// Free user-created spacing rules still detach on individual moves.
export function isContentRow(document: EditorDocument, row: DistributionRule) {
  const members = document.layers.filter((l) => row.layerIds.includes(l.id));
  const group = members[0]?.groupId;
  return !!(
    (group && members.every((l) => l.groupId === group)) ||
    row.offsets ||
    row.sections ||
    members.some(isDistributionSeparator) ||
    (row.axis === "x" &&
      document.alignments?.some(
        (rule) => rule.maxWidthRatio && row.layerIds.every((id) => rule.layerIds.includes(id)),
      ))
  );
}

export function contiguous(row: string[], ids: string[]) {
  const start = row.indexOf(ids[0]);
  return start >= 0 && ids.every((id, i) => row[start + i] === id);
}

export function rangeParent(document: EditorDocument, ids: string[], axis: "x" | "y") {
  const { selected, overlaps, matches } = membership(ids);
  const parent = document.distributions?.find(
    (row) => row.axis === axis && !matches(row) && overlaps(row) && isContentRow(document, row),
  );
  if (!parent) return;
  const order = parent.layerIds.filter((id) => selected.has(id));
  return { parent, order, valid: order.length === selected.size && contiguous(parent.layerIds, order) };
}

export function minimumGap(layers: WatermarkLayer[]) {
  let gap = 0;
  for (const layer of layers) {
    if (!isDistributionSeparator(layer)) continue;
    const shape = layer.shapeOptions;
    gap = Math.max(gap, 4, shape?.kind === "dot" ? shape.width * 0.625 : 0);
  }
  return gap;
}

// Detach only the positioning edge. Batch edits use the same width budget.
export function releaseEdge(rule: AlignmentRule, rows: DistributionRule[]) {
  if (!rule.maxWidthRatio) return false;
  const row = rows.find((r) => r.axis === "x" && r.layerIds.every((id) => rule.layerIds.includes(id)));
  rule.fitOnlyGap ??= row?.range?.gap ?? row?.free?.gap ?? 0;
  delete rule.alignStartTo;
  return true;
}
