import { editableLayout, hasLayoutRules } from "./document-layout.ts";
import { resolveLayerContent } from "./editor-model.ts";
import { cropPixels } from "./photo-crop.ts";
import type { EditorDocument, PhotoAsset } from "./types";

type Project = (doc: EditorDocument, photo: PhotoAsset) => EditorDocument;
type Inputs = Pick<PhotoAsset, "metadata" | "overrides" | "profile" | "crop" | "width" | "height" | "fileName" | "sourceRevision">;
type Entry = { revision: number; input: Inputs; document: EditorDocument; editable: EditorDocument };

// A layout depends on the authored constraints, final cropped dimensions,
// evaluated layer values (including fallbacks/brand marks) and loaded fonts.
// Never key by template ID or copy an entire thumbnail into a cache key.
function layoutInputKey(doc: EditorDocument, photo: PhotoAsset, revision: number) {
  const { width, height } = cropPixels(photo);
  const values = [];
  for (const layer of doc.layers) {
    const value = resolveLayerContent(layer, photo);
    if (value.text.length > 4096) return;
    values.push(value);
  }
  const key = JSON.stringify([revision, width, height, doc, values]);
  return key.length <= 32768 ? key : undefined;
}

// One bounded cache per rendering context. Output jobs with different sizes
// and JPEG dot floors must never share evaluated documents.
export function memoizeLayout(resolve: Project, metricsRevision: () => number): Project {
  const recent = new Map<string, EditorDocument>();
  return (doc, photo) => {
    const key = layoutInputKey(doc, photo, metricsRevision());
    if (key === undefined) return resolve(doc, photo);
    const cached = recent.get(key);
    if (cached) recent.delete(key);
    const result = cached ?? resolve(doc, photo);
    if (recent.size >= 128) recent.delete(recent.keys().next().value!);
    recent.set(key, result);
    return result;
  };
}

// Only immutable editor documents enter the identity cache. Partial group
// positioning can mutate its probe between calls, so project always evaluates
// its key from the current values. Neither cache owns an original image.
export function createLayoutCache(resolve: Project, metricsRevision: () => number) {
  const entries = new WeakMap<EditorDocument, WeakMap<object, Entry>>();
  const measure = memoizeLayout(resolve, metricsRevision);
  const project: Project = (doc, photo) => hasLayoutRules(doc, photo) ? measure(doc, photo) : doc;
  function prepare(doc: EditorDocument, photo: PhotoAsset) {
    let images = entries.get(doc);
    if (!images) {
      images = new WeakMap();
      entries.set(doc, images);
    }
    // Applying or undoing overrides wraps the immutable inputs in a fresh
    // PhotoAsset. Keep the prepared view keyed by the retained edit, not by
    // that transient wrapper. A shared key alone never establishes a match.
    const { metadata, overrides, profile, crop, width, height, fileName, sourceRevision } = photo;
    const identity = overrides ?? metadata ?? photo;
    let entry = images.get(identity);
    const input = entry?.input;
    const revision = metricsRevision();
    if (entry?.revision !== revision || !input ||
        input.metadata !== metadata || input.overrides !== overrides || input.profile !== profile ||
        input.crop !== crop || input.width !== width || input.height !== height ||
        input.fileName !== fileName || input.sourceRevision !== sourceRevision) {
      const document = project(doc, photo);
      entry = {
        revision, document, editable: editableLayout(doc, document),
        input: { metadata, overrides, profile, crop, width, height, fileName, sourceRevision },
      };
      images.set(identity, entry);
    }
    return entry;
  }
  return {project, prepare};
}
