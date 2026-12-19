import { useEffect, useMemo, useState } from "react";
import { createLayoutCache } from "./layout-cache";
import { ensureFontsLoaded, fontMetricsRevision, fontsChangedEvent } from "./font-library";
import { measureWatermarkText as textSize } from "./watermark-text";
import {
  type OutputLayout,
  editableLayout,
  hasLayoutRules,
  measureDocumentLayers,
  layoutIssues,
  resolveDocumentLayout,
  setDistributionRange,
} from "./document-layout";
import { isVisible } from "./canvas-camera";
import { isNonTextSource } from "./layer-graphics";
import { reorientTemplateDocument } from "./template-layout";
import { cropPixels } from "./photo-crop";
import { calculateGeometry, layerPosition, resolveLayerText } from "./editor-model";
import { graphicLayerDimensions, isGraphicSource } from "./layer-graphics";
import type { DistributionRange, EditorDocument, PhotoAsset, TemplateRecord } from "./types";

export const resolveBrowserLayout = (document: EditorDocument, photo: PhotoAsset, output?: OutputLayout) =>
  resolveDocumentLayout(document, photo, textSize,output);
export const resolveEditableBrowserLayout = (document: EditorDocument, photo: PhotoAsset) =>
  editableLayout(document, resolveBrowserLayout(document, photo));
export const reorientBrowserTemplateDocument = (
  template: TemplateRecord | undefined,
  before: PhotoAsset,
  after: PhotoAsset,
  document: EditorDocument,
) => reorientTemplateDocument(template, before, after, document, textSize);
export const measureBrowserLayers = (document: EditorDocument, photo: PhotoAsset, ids: string[]) =>
  measureDocumentLayers(document, photo, textSize, ids);
export const layoutBrowserIssues = (document: EditorDocument, photo: PhotoAsset) =>
  (() => {
    let entries = issueCache.get(document);
    if (!entries) {
      entries = new Map();
      issueCache.set(document, entries);
    }
    const crop = cropPixels(photo);
    const key = JSON.stringify([
      crop.width, crop.height,
      document.layers.map(layer => [layer.id, layer.visible, resolveLayerText(layer, photo)]),
    ]);
    const cached = entries.get(key);
    if (cached) return cached;
    const result = layoutIssues(document, photo, textSize);
    entries.set(key, result);
    if (entries.size > 128) entries.delete(entries.keys().next().value!);
    return result;
  })();

// Batch previews need a bounded geometric guard for every target. The full
// raster collision pass remains an export-time check, while this inexpensive
// box pass prevents a 3,000-photo trial from allocating a canvas per row.
export const layoutBatchIssues = (document: EditorDocument, photo: PhotoAsset) => {
  if (document.layers.some(layer => resolveLayerText(layer, photo).length > 32)) {
    return layoutIssues(document, photo, textSize);
  }
  const geometry = calculateGeometry(photo, document);
  const boxes = document.layers.filter(layer => isVisible(layer, document.regions) && resolveLayerText(layer, photo).trim())
    .map(layer => {
      const text = resolveLayerText(layer, photo);
      const size = isGraphicSource(layer.source)
        ? graphicLayerDimensions(layer as never)
        : { width: text.length * layer.fontSize * 0.75, height: layer.fontSize };
      const oriented = layer.rotation ? { width: size.height, height: size.width } : size;
      const position = layerPosition(layer, geometry);
      return { id: layer.id, bounds: {
        x: position.x - oriented.width / 2, y: position.y - oriented.height / 2,
        width: oriented.width, height: oriented.height,
      }};
    });
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i].bounds, b = boxes[j].bounds;
      if (a.x < b.x + b.width - 0.01 && a.x + a.width > b.x + 0.01 &&
          a.y < b.y + b.height - 0.01 && a.y + a.height > b.y + 0.01) {
        const left = document.layers.find(layer => layer.id === boxes[i].id)?.name ?? boxes[i].id;
        const right = document.layers.find(layer => layer.id === boxes[j].id)?.name ?? boxes[j].id;
        return [{ layerId: boxes[i].id, message: "「" + left + "」与「" + right + "」重叠" }];
      }
    }
  }
  return [];
};

const issueCache = new WeakMap<EditorDocument, Map<string, ReturnType<typeof layoutIssues>>>();
export const setBrowserDistributionRange = (
  document: EditorDocument,
  photo: PhotoAsset,
  ids: string[],
  axis: "x" | "y",
  setting: Pick<DistributionRange, "reference" | "ratio"> | null,
) => setDistributionRange(document, photo, ids, axis, setting, textSize);

export function useDocumentLayouts(raw: Record<string, EditorDocument>, photos: PhotoAsset[]) {
  const [revision, setRevision] = useState(0);
  const [cache] = useState(() => createLayoutCache(resolveBrowserLayout, fontMetricsRevision));
  const families = useMemo(
    () =>
      JSON.stringify([
        ...new Set(
          Object.values(raw)
            .filter((doc) => hasLayoutRules(doc))
            .flatMap((doc) =>
              doc.layers
                .filter((layer) => !isNonTextSource(layer.source) && isVisible(layer, doc.regions))
                .map((layer) => layer.fontFamily),
            ),
        ),
      ]),
    [raw],
  );
  useEffect(() => {
    let alive = true;
    const load = () => {
      void ensureFontsLoaded(JSON.parse(families))
        .then(() => {
          if (alive) setRevision((value) => value + 1);
        })
        .catch(() => {});
    };
    if (families !== "[]") load();
    window.addEventListener(fontsChangedEvent, load);
    return () => {
      alive = false;
      window.removeEventListener(fontsChangedEvent, load);
    };
  }, [families]);
  const layouts = useMemo(() => {
    const byId = new Map(photos.map((photo) => [photo.id, photo]));
    const edits: [string, EditorDocument][] = [];
    const documents = Object.fromEntries(
      Object.entries(raw).map(([id, doc]) => {
        const photo = byId.get(id);
        if (!photo || !hasLayoutRules(doc, photo)) return [id, doc];
        const entry = cache.prepare(doc, photo);
        if (entry.editable !== entry.document) edits.push([id, entry.editable]);
        return [id, entry.document];
      }),
    );
    const editableDocuments = edits.length ? { ...documents, ...Object.fromEntries(edits) } : documents;
    return { documents, editableDocuments };
  }, [raw, photos, revision, cache]);
  // Any baseline compared with a resolved document must use the same font
  // measurements, including when restoring a session before fonts are ready.
  return { ...layouts, fontRevision: revision, layoutCache: cache };
}
