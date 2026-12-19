import type { EditorDocument, PhotoAsset, TextOptions, WatermarkLayer } from "./types";
import { isGraphicSource, isNonTextSource } from "./layer-graphics.ts";
import { sameLayoutValue } from "./template-layout.ts";
import { overrideFields, protectedFields } from "./workspace/missing-metadata.ts";

export type BatchSyncOptions = {
  frame: boolean; regions: boolean; style: boolean; position: boolean; content: boolean;
  visibility: boolean; overrides: boolean; addMissing: boolean; includeLocked: boolean;
  layerIds?: string[];
};
export const defaultBatchSyncOptions = (): BatchSyncOptions => ({
  frame: true, regions: true, style: false, position: false, content: false,
  visibility: false, overrides: false, addMissing: false, includeLocked: false,
});

const layerKind = (source: string) => source === "brandMark" || isNonTextSource(source) ? source : "text";

function appearanceFields(source: string): (keyof WatermarkLayer)[] {
  if (source === "brandMark")
    return ["brandOptions", "fontFamily", "fontSize", "fontWeight", "letterSpacing", "color", "opacity"];
  if (source === "signatureImage") return ["fontSize", "opacity"];
  if (isGraphicSource(source)) {
    return ["color", "opacity", source === "shape" ? "shapeOptions" : source === "paletteStrip" ? "paletteOptions" : "markOptions"];
  }
  return ["fontFamily", "fontSize", "fontWeight", "letterSpacing", "lineHeight", "textAlign", "color", "opacity"];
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

/** Only the changed paths get new identities. Documents are immutable until an editor clones them. */
export function synchronizeDocument(
  source: EditorDocument,
  target: EditorDocument,
  options: BatchSyncOptions,
  sourceOverrides: PhotoAsset["overrides"] = {},
  targetOverrides: PhotoAsset["overrides"] = {},
) {
  const frame = options.frame && !sameLayoutValue(source.frame, target.frame) ? source.frame : target.frame;
  const regions = options.regions && !sameLayoutValue(source.regions, target.regions) ? source.regions : target.regions;
  const frameChanged = frame !== target.frame || regions !== target.regions;
  const base = frameChanged ? { ...target, frame, regions } : target;
  if (!(options.style || options.position || options.content || options.visibility || options.overrides || options.addMissing)) {
    return { document: base, overrides: targetOverrides, matched: 0, skipped: 0, added: 0, changed: frameChanged };
  }

  const selected = options.layerIds && new Set(options.layerIds);
  const layers = target.layers.slice();
  const index = new Map(layers.map((layer, i) => [layer.id, i]));
  const lockedGroups = new Set(layers.flatMap(layer => layer.locked && layer.groupId ? [layer.groupId] : []));
  const lockedFields = options.overrides && !options.includeLocked ? protectedFields(target) : undefined;
  const overrides = { ...targetOverrides };
  const positioned = new Set<string>();
  let matched = 0, skipped = 0, added = 0, layersChanged = false;
  for (const origin of source.layers) {
    if (selected && !selected.has(origin.id)) continue;
    const i = index.get(origin.id);
    let destination = i === undefined ? undefined : layers[i];
    if (destination && ((!options.includeLocked && (destination.locked ||
        (destination.groupId && lockedGroups.has(destination.groupId)))) ||
        layerKind(destination.source) !== layerKind(origin.source))) {
      skipped++;
      continue;
    }
    if (!destination) {
      if (!options.addMissing || layers.length >= 100) { skipped++; continue; }
      destination = { ...origin };
      delete destination.groupId;
      layers.push(destination);
      added++;
      layersChanged = true;
    }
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
    if (i !== undefined && (!sameLayoutValue(textOptions, previous.textOptions) ||
        fields.some(key => !sameLayoutValue(origin[key], previous[key])))) {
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

  let document = layersChanged ? { ...base, layers } : base;
  if (positioned.size) {
    const rules = <T extends { layerIds: string[] }>(current: T[] = [], incoming: T[] = []) => [
      ...current.filter(rule => !rule.layerIds.some(id => positioned.has(id))),
      ...incoming.filter(rule => rule.layerIds.every(id => positioned.has(id))),
    ];
    const distributions = rules(target.distributions, source.distributions);
    const alignments = rules(target.alignments, source.alignments);
    if (!sameLayoutValue(distributions, target.distributions ?? []) || !sameLayoutValue(alignments, target.alignments ?? [])) {
      document = { ...document };
      if (distributions.length) document.distributions = distributions; else delete document.distributions;
      if (alignments.length) document.alignments = alignments; else delete document.alignments;
    }
  }
  const valuesChanged = !sameLayoutValue(overrides, targetOverrides);
  return {
    document, overrides: valuesChanged ? overrides : targetOverrides, matched, skipped, added,
    changed: document !== target || valuesChanged,
  };
}
