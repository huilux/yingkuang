import { retainDisplayedAnchors, retainRowPositions } from "./document-layout.ts";
import { calculateGeometry } from "./editor-model.ts";
import { contiguous, isContentRow, membership, releaseEdge } from "./distribution-rules.ts";
import { arrangementAxis } from "./selection-model.ts";
import type { EditorDocument, PhotoAsset, TextOptions, WatermarkLayer } from "./types";
import { isGraphicSource, isNonTextSource } from "./layer-graphics.ts";
import { sameLayoutValue } from "./template-layout.ts";
import { overrideFields, protectedFields } from "./workspace/missing-metadata.ts";

export type BatchSyncOptions = {
  frame: boolean;
  regions: boolean;
  style: boolean;
  position: boolean;
  content: boolean;
  visibility: boolean;
  overrides: boolean;
  addMissing: boolean;
  includeLocked: boolean;
  layerIds?: string[];
};
export const defaultBatchSyncOptions = (): BatchSyncOptions => ({
  frame: true,
  regions: true,
  style: false,
  position: false,
  content: false,
  visibility: false,
  overrides: false,
  addMissing: false,
  includeLocked: false,
});

// Keep existing slots for unchanged or partially updated rules. Moving
// one row to the end can change both the dependency order and no-op checks.
function orderedReplacement<T extends { layerIds: string[] }>(
  existing: T[] | undefined,
  candidates: T[],
  axis: (rule: T) => string,
) {
  if (!existing) return candidates;
  const pending = new Set(candidates);
  const ordered: T[] = [];
  for (const old of existing) {
    const { matches } = membership(old.layerIds);
    const replacement = candidates.find((r) => pending.has(r) && axis(r) === axis(old) && matches(r));
    if (replacement) {
      ordered.push(replacement);
      pending.delete(replacement);
    }
  }
  return [...ordered, ...pending];
}

const layerKind = (source: string) => (source === "brandMark" || isNonTextSource(source) ? source : "text");

function appearanceFields(source: string): (keyof WatermarkLayer)[] {
  if (source === "brandMark")
    return ["brandOptions", "fontFamily", "fontSize", "fontWeight", "letterSpacing", "color", "opacity"];
  if (source === "signatureImage") return ["fontSize", "opacity"];
  if (isGraphicSource(source)) {
    return [
      "color",
      "opacity",
      source === "shape" ? "shapeOptions" : source === "paletteStrip" ? "paletteOptions" : "markOptions",
    ];
  }
  return [
    "fontFamily",
    "fontSize",
    "fontWeight",
    "letterSpacing",
    "lineHeight",
    "textAlign",
    "color",
    "opacity",
  ];
}

// One textOptions record contains both field behavior and visual fitting.
function textSettings(origin: WatermarkLayer, target: WatermarkLayer, options: BatchSyncOptions) {
  if (isNonTextSource(origin.source) || !(options.style || options.content)) return target.textOptions;
  const values = { ...target.textOptions };
  const copy = (key: keyof TextOptions) => {
    const value = origin.textOptions?.[key];
    if (value === undefined) delete values[key];
    else Object.assign(values, { [key]: value });
  };
  if (options.content) {
    copy("variables");
    copy("missing");
    copy("fallback");
  }
  if (options.style) {
    copy("maxWidth");
    copy("maxHeight");
    copy("minFontSize");
    copy("wrap");
  }
  return Object.keys(values).length ? values : undefined;
}

// Restore a group only when every member was copied and existing members
// agree on membership. A partial copy must not join an unrelated group.
function restoreAddedGroups(
  source: EditorDocument,
  layers: WatermarkLayer[],
  added: Set<string>,
  copied: Set<string>,
) {
  const restored = new Set<string>();
  const groups = new Set(source.layers.flatMap((l) => (added.has(l.id) && l.groupId ? [l.groupId] : [])));
  for (const group of groups) {
    const members = new Set(source.layers.filter((l) => l.groupId === group).map((l) => l.id));
    if (members.size < 2 || [...members].some((id) => !copied.has(id))) continue;
    if (layers.some((l) => l.groupId === group && !members.has(l.id))) continue;
    const remaining = layers.filter((l) => members.has(l.id) && !added.has(l.id));
    // Deletion automatically dissolves a group when only one member remains.
    if (remaining.some((l) => l.groupId !== group && (l.groupId || remaining.length !== 1))) continue;
    layers.forEach((layer, i) => {
      if (!members.has(layer.id)) return;
      if (layer.groupId !== group) layers[i] = { ...layer, groupId: group };
      if (added.has(layer.id)) restored.add(layer.id);
    });
  }
  return restored;
}

// Deletion shortens both the content row and its fitting/positioning rules.
// Insert only restored slots, keeping the target's order, anchors and budget.
function restoreSlots(target: EditorDocument, source: EditorDocument, restored: Set<string>) {
  if (!restored.size) return target;
  // Other groups may have missing members too. Compare the surviving
  // sequence, then insert only the new slots from this copy operation.
  const existing = new Set(target.layers.map((l) => l.id));
  const present = (ids: string[]) => ids.filter((id) => existing.has(id) || restored.has(id));
  const matches = (before: string[], incoming: string[]) =>
    incoming.some((id) => restored.has(id)) &&
    sameLayoutValue(
      incoming.filter((id) => existing.has(id)),
      before,
    );
  const next = { ...target };
  if (target.distributions)
    next.distributions = target.distributions.map((row) => {
      const incoming = source.distributions?.find(
        (r) => row.axis === r.axis && matches(row.layerIds, r.layerIds),
      );
      if (!incoming) return row;
      const copy = { ...row, layerIds: present(incoming.layerIds) };
      if (row.offsets) copy.offsets = copy.layerIds.map((id) => row.offsets![row.layerIds.indexOf(id)] ?? 0);
      if (row.sections) {
        copy.sections = row.sections.filter((part) => contiguous(copy.layerIds, part.layerIds));
        if (!copy.sections.length) delete copy.sections;
      }
      return copy;
    });
  if (target.alignments)
    next.alignments = target.alignments.map((rule) => {
      // Pruning a deleted anchor also unlinks the dependent caption. Reconnect
      // only if that caption's remaining rule has not been edited or locked.
      const linked = source.alignments?.find(
        ({ alignStartTo, ...rest }) =>
          alignStartTo && restored.has(alignStartTo) && sameLayoutValue(rest, rule),
      );
      if (linked && !target.layers.some((l) => l.locked && rule.layerIds.includes(l.id)))
        return { ...rule, alignStartTo: linked.alignStartTo };
      const incoming = source.alignments?.find(
        (r) =>
          arrangementAxis(r.action, r.reference) === arrangementAxis(rule.action, rule.reference) &&
          matches(rule.layerIds, r.layerIds),
      );
      return incoming ? { ...rule, layerIds: present(incoming.layerIds) } : rule;
    });
  return next;
}

/** Only the changed paths get new identities. Documents are immutable until an editor clones them. */
export function synchronizeDocument(
  source: EditorDocument,
  target: EditorDocument,
  options: BatchSyncOptions,
  sourceOverrides: PhotoAsset["overrides"] = {},
  targetOverrides: PhotoAsset["overrides"] = {},
  displayedTarget: EditorDocument = target,
  projection?: { photo: PhotoAsset; resolve: (doc: EditorDocument, photo: PhotoAsset) => EditorDocument },
) {
  const frame = options.frame && !sameLayoutValue(source.frame, target.frame) ? source.frame : target.frame;
  const regions =
    options.regions && !sameLayoutValue(source.regions, target.regions) ? source.regions : target.regions;
  const frameChanged = frame !== target.frame || regions !== target.regions;
  const base = frameChanged ? { ...target, frame, regions } : target;
  if (
    !(
      options.style ||
      options.position ||
      options.content ||
      options.visibility ||
      options.overrides ||
      options.addMissing
    )
  ) {
    return {
      document: base,
      overrides: targetOverrides,
      matched: 0,
      skipped: 0,
      added: 0,
      changed: frameChanged,
    };
  }

  const selected = options.layerIds && new Set(options.layerIds);
  const layers = target.layers.slice();
  const index = new Map(layers.map((layer, i) => [layer.id, i]));
  const lockedGroups = new Set(
    layers.flatMap((layer) => (layer.locked && layer.groupId ? [layer.groupId] : [])),
  );
  const lockedFields = options.overrides && !options.includeLocked ? protectedFields(target) : undefined;
  const overrides = { ...targetOverrides };
  const positioned = new Set<string>();
  const additions = new Set<string>();
  const copied = new Set<string>();
  let matched = 0,
    skipped = 0,
    added = 0,
    layersChanged = false;
  for (const origin of source.layers) {
    if (selected && !selected.has(origin.id)) continue;
    const i = index.get(origin.id);
    let destination = i === undefined ? undefined : layers[i];
    if (
      destination &&
      ((!options.includeLocked &&
        (destination.locked || (destination.groupId && lockedGroups.has(destination.groupId)))) ||
        layerKind(destination.source) !== layerKind(origin.source))
    ) {
      skipped++;
      continue;
    }
    if (!destination) {
      if (!options.addMissing || layers.length >= 100) {
        skipped++;
        continue;
      }
      destination = { ...origin };
      delete destination.groupId;
      layers.push(destination);
      additions.add(origin.id);
      added++;
      layersChanged = true;
    }
    copied.add(origin.id);
    const fields: (keyof WatermarkLayer)[] = [];
    if (options.content && !isNonTextSource(origin.source)) {
      fields.push("source", "customValue", "name");
    }
    if (options.style) fields.push(...appearanceFields(origin.source));
    if (options.position) {
      fields.push("region", "x", "y", "rotation");
      positioned.add(origin.id);
    }
    if (options.visibility) fields.push("visible");
    const previous = destination;
    const textOptions = textSettings(origin, destination, options);
    if (
      i !== undefined &&
      (!sameLayoutValue(textOptions, previous.textOptions) ||
        fields.some((key) => !sameLayoutValue(origin[key], previous[key])))
    ) {
      const next = { ...destination };
      if (textOptions) next.textOptions = textOptions;
      else delete next.textOptions;
      for (const key of fields) {
        if (origin[key] === undefined) delete next[key];
        else Object.assign(next, { [key]: origin[key] });
      }
      layers[i] = next;
      destination = next;
      layersChanged = true;
    }
    let copyValue = false;
    if (options.overrides) {
      const destinationFields = overrideFields(destination);
      for (const key of overrideFields(origin)) {
        if (!destinationFields.has(key) || lockedFields?.has(key)) continue;
        copyValue = true;
        if (sourceOverrides[key] !== undefined) overrides[key] = sourceOverrides[key];
        else delete overrides[key];
      }
    }
    if (!fields.length && !copyValue && i !== undefined && !options.addMissing) skipped++;
    else matched++;
  }

  const restored = restoreAddedGroups(source, layers, additions, copied);
  target = restoreSlots(target, source, restored);
  let document = layersChanged ? { ...target, frame, regions, layers } : base;
  // Copying an identical selection must not rewrite a rule shared with
  // other layers. Compare authored positions, never the fitted geometry.
  const samePositions =
    positioned.size > 0 &&
    sameLayoutValue(source.distributions, target.distributions) &&
    sameLayoutValue(source.alignments, target.alignments) &&
    layers.every(
      (l, i) =>
        !positioned.has(l.id) ||
        (target.layers[i] &&
          l.region === target.layers[i].region &&
          l.x === target.layers[i].x &&
          l.y === target.layers[i].y &&
          l.rotation === target.layers[i].rotation),
    );
  if (positioned.size && !samePositions) {
    const { contains, overlaps } = membership(positioned);
    // Copy only selected corrections from a matching row. In particular, a
    // locked neighbour may still own the target row's alignment and budget.
    const partial = (target.distributions ?? []).filter(
      (row) => overlaps(row) && !contains(row) && isContentRow(target, row),
    );
    const distributions = orderedReplacement(
      target.distributions,
      [
        ...(target.distributions ?? []).filter((row) => !overlaps(row)),
        ...partial.map((row) => {
          const incoming = source.distributions?.find(
            (r) =>
              r.axis === row.axis &&
              row.layerIds.every((id) => !positioned.has(id) || r.layerIds.includes(id)),
          );
          if (!incoming) return row;
          const copy = { ...row };
          const offsets = row.layerIds.map((id, i) =>
            positioned.has(id)
              ? (incoming.offsets?.[incoming.layerIds.indexOf(id)] ?? 0)
              : (row.offsets?.[i] ?? 0),
          );
          if (offsets.some(Boolean)) copy.offsets = offsets;
          else delete copy.offsets;
          // A section belongs to its complete selection. Copying ISO alone
          // must not remove a target range for all four exposure parameters.
          const kept = (row.sections ?? []).filter((s) => !contains(s));
          const sections = orderedReplacement(
            row.sections,
            [
              ...kept,
              ...(incoming.sections ?? []).filter(
                (s) =>
                  contains(s) &&
                  s.layerIds.length < row.layerIds.length &&
                  contiguous(row.layerIds, s.layerIds) &&
                  !kept.some((k) => membership(k.layerIds).overlaps(s)),
              ),
            ],
            () => row.axis,
          );
          if (sections.length) copy.sections = sections;
          else delete copy.sections;
          return copy;
        }),
        ...(source.distributions ?? []).filter(
          (rule) =>
            contains(rule) &&
            !partial.some((row) => row.axis === rule.axis && membership(row.layerIds).overlaps(rule)),
        ),
      ],
      (r) => r.axis,
    );
    const shared = (target.alignments ?? []).filter((r) => overlaps(r) && !contains(r));
    const partialFits = shared.filter((rule) => rule.maxWidthRatio !== undefined);
    const incoming = (source.alignments ?? []).filter(contains).flatMap((rule) => {
      if (!rule.maxWidthRatio || !partialFits.some((fit) => membership(fit.layerIds).overlaps(rule)))
        return [rule];
      if (rule.fitOnlyGap !== undefined) return [];
      const position = { ...rule };
      delete position.maxWidthRatio;
      return [position];
    });
    const released = { x: new Set<string>(), y: new Set<string>() };
    // Manual movement detaches a free distribution in the source. Copy
    // that move without reverting the target's remaining members to old
    // authoring coordinates (the displayed row may have been translated).
    for (const row of target.distributions ?? []) {
      if (!overlaps(row) || contains(row) || partial.includes(row)) continue;
      for (const id of row.layerIds) if (!positioned.has(id)) released[row.axis].add(id);
    }
    const alignments = orderedReplacement(
      target.alignments,
      [
        ...(target.alignments ?? []).filter((rule) => !overlaps(rule)),
        ...shared.flatMap((rule) => {
          const axis = arrangementAxis(rule.action, rule.reference);
          const members = membership(rule.layerIds);
          const conflict = incoming.some(
            (r) =>
              r.fitOnlyGap === undefined &&
              arrangementAxis(r.action, r.reference) === axis &&
              members.overlaps(r),
          );
          // A cross-row selection also splits when the source has no
          // replacement edge. Retaining that selection would drag the rest.
          const split =
            !partial.some((row) => row.axis === axis && membership(row.layerIds).contains(rule)) &&
            !source.alignments?.some((r) => sameLayoutValue(r, rule));
          if (rule.fitOnlyGap !== undefined || (!conflict && !split)) return [rule];
          for (const id of rule.layerIds) if (!positioned.has(id)) released[axis].add(id);
          const copy = { ...rule };
          return releaseEdge(copy, distributions) ? [copy] : [];
        }),
        ...incoming,
      ],
      (r) => (r.fitOnlyGap !== undefined ? "fit" : arrangementAxis(r.action, r.reference)),
    ).map((rule) => {
      if (!rule.alignStartTo || layers.some((layer) => layer.id === rule.alignStartTo)) return rule;
      const copy = { ...rule };
      delete copy.alignStartTo;
      return copy;
    });
    if (
      !sameLayoutValue(distributions, target.distributions ?? []) ||
      !sameLayoutValue(alignments, target.alignments ?? [])
    ) {
      document = { ...document };
      if (distributions.length) document.distributions = distributions;
      else delete document.distributions;
      if (alignments.length) document.alignments = alignments;
      else delete document.alignments;
    }
    if (released.x.size || released.y.size) {
      // Mutate only the new snapshot, never the target, source, or preview.
      document = structuredClone(document);
      for (const axis of ["x", "y"] as const) {
        const affected = released[axis];
        if (!affected.size) continue;
        retainDisplayedAnchors(document, displayedTarget, axis, new Set(), affected);
        if (projection) {
          const { photo, resolve } = projection;
          retainRowPositions(
            document,
            displayedTarget,
            axis,
            affected,
            calculateGeometry(photo, document),
            (d) => resolve(d, photo),
          );
        }
      }
    }
  }
  const valuesChanged = !sameLayoutValue(overrides, targetOverrides);
  return {
    document,
    overrides: valuesChanged ? overrides : targetOverrides,
    matched,
    skipped,
    added,
    changed: document !== target || valuesChanged,
  };
}
