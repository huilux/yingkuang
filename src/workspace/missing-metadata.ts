import { isVisible } from "../canvas-camera.ts";
import { resolveLayerContent, templateLayoutFor, usesFallback } from "../editor-model.ts";
import { isExifField } from "../parameter-options.ts";
import { expandTextPattern } from "../text-options.ts";
import type { EditorDocument, MetadataKey, PhotoAsset, TemplateRecord, WatermarkLayer } from "../types";

// Share the parser with rendering, including optional sections and escaped
// braces. Only per-photo fields can be copied, never personal profile data.
export function overrideFields(layer: WatermarkLayer) {
  const fields = new Set<MetadataKey>();
  function collect(key: string, format?: string) {
    if (isExifField(key) || key === "fileName" || key === "dimensions") fields.add(key);
    if (key === "make" && format === "brand") fields.add("model");
    if (key === "model" && format === "short") fields.add("make");
    return undefined;
  }
  if (layer.source==="brandMark") {
    const field=layer.brandOptions?.field??"make";
    if(field==="make"){fields.add("make");fields.add("model");}
    if(field==="lens") fields.add("exif:LensMake");
  } else if (layer.source === "custom" && layer.textOptions?.variables) {
    expandTextPattern(layer.customValue, collect);
  } else {
    collect(layer.source);
  }
  return fields;
}

// A photo override affects every occurrence of the field, including variables
// in other layers, even if only one layer prompted the user to fill it.
export function protectedFields(design: EditorDocument) {
  const locked = new Set<string>();
  const groups = new Set<string>();
  for (const layer of design.layers) {
    if (layer.locked && layer.groupId) groups.add(layer.groupId);
  }
  for (const layer of design.layers) {
    if (!layer.locked && !(layer.groupId && groups.has(layer.groupId))) continue;
    for (const key of overrideFields(layer)) locked.add(key);
  }
  return locked;
}

// Exclude hidden layers, optional segments and usable fallback text. Visibility
// toggles remain available for locked layers, but filling their fields does not.
export function missingMetadata(design: EditorDocument, photo: PhotoAsset) {
  const fields = new Set<MetadataKey>();
  const layerIds = new Set<string>();
  for (const layer of design.layers) {
    if (!isVisible(layer, design.regions)) continue;
    const content = resolveLayerContent(layer, photo);
    if (usesFallback(layer) && !content.issues.length) continue;
    for (const key of content.missing) {
      if (!isExifField(key)) continue;
      fields.add(key);
      layerIds.add(layer.id);
    }
  }
  const locked = protectedFields(design);
  return { fields: [...fields], editable: [...fields].filter(key => !locked.has(key)), layerIds };
}

export function worksWithoutExif(template: TemplateRecord, photo: PhotoAsset) {
  const layout = templateLayoutFor(template, photo);
  return !!layout && !missingMetadata(layout, { ...photo, metadata: {}, overrides: {} }).fields.length;
}
