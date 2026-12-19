import { synchronizeDocument, type BatchSyncOptions } from "./batch-sync.ts";
import { photoOrientation, templateLayoutFor } from "./editor-model.ts";
import { editableLayout, hasLayoutRules } from "./document-layout.ts";
import { photoContentIssues } from "./photo-issues.ts";
import { sameLayoutValue } from "./template-layout.ts";
import type { EditorDocument, PhotoAsset, TemplateRecord } from "./types";

type Operation =
  | { kind: "template"; template: TemplateRecord }
  | { kind: "canvas"; document: EditorDocument; templateId: string }
  | { kind: "custom"; document: EditorDocument; source: PhotoAsset; options: BatchSyncOptions };

export type BatchTargets = {
  photos: PhotoAsset[];
  documents: Record<string, EditorDocument>;
  templates: Record<string, string>;
  rawDocuments?: Record<string, EditorDocument>;
  resolve?: (document: EditorDocument, photo: PhotoAsset) => EditorDocument;
};

export type BatchItem = {
  photo: PhotoAsset;
  document: EditorDocument;
  templateId?: string;
  changed: boolean;
  skipped: number;
  issue?: string;
};

export type BatchPlan = ReturnType<typeof planBatch>;

// A plan holds immutable references. Rendering samples and committing use the
// same targets, layer decisions and overrides, including filtered-out photos.
export function planBatch(
  { photos, documents, templates, rawDocuments, resolve }: BatchTargets,
  operation: Operation,
) {
  const items: BatchItem[] = [];
  let skipped = 0,
    attention = 0;
  for (const original of photos) {
    const current = documents[original.id];
    if (!current) continue;
    const authored = rawDocuments?.[original.id] ?? current;
    const editable = editableLayout(authored, current);
    // Only remeasure a possible position-only difference. Shared documents,
    // changed frame settings and different templates need no font work.
    const layoutChanged = (candidate: EditorDocument) => {
      if (
        candidate === editable ||
        sameLayoutValue(authored, candidate) ||
        (authored !== editable && sameLayoutValue(editable, candidate))
      )
        return false;
      if (
        !resolve ||
        !hasLayoutRules(candidate) ||
        candidate.layers.length !== editable.layers.length ||
        !sameLayoutValue(candidate.frame, editable.frame) ||
        !sameLayoutValue(candidate.regions, editable.regions)
      )
        return true;
      // Legacy sessions can contain derived centers. Compare those positions
      // on the same photo, without concealing a change to an authored style.
      if (
        candidate.layers.some((l, i) => {
          const old = editable.layers[i];
          if (l.visible !== old.visible) return true;
          // Old snapshots can contain the fitted size itself. Compare their
          // visible geometry, but keep authored size edits on unfitted inputs.
          return !sameLayoutValue(old, current.layers[i]) && !sameLayoutValue({ ...l, x: old.x, y: old.y }, old);
        })
      )
        return true;
      return !sameLayoutValue(resolve(candidate, original), current);
    };
    let item: BatchItem;
    if (operation.kind === "custom") {
      const result = synchronizeDocument(
        operation.document,
        editable,
        operation.options,
        operation.source.overrides,
        original.overrides,
        current,
        resolve ? { photo: original, resolve } : undefined,
      );
      const photo =
        operation.options.overrides && !sameLayoutValue(original.overrides ?? {}, result.overrides)
          ? { ...original, overrides: result.overrides }
          : original;
      const document = result.document === editable ? authored : result.document;
      const changed =
        photo !== original || (result.changed && (!operation.options.position || layoutChanged(document)));
      item = { photo, document, changed, skipped: result.skipped };
    } else {
      const templateId = operation.kind === "canvas" ? operation.templateId : operation.template.id;
      const document =
        operation.kind === "canvas" ? operation.document : templateLayoutFor(operation.template, original);
      if (!document) throw new Error("模板缺少可用布局");
      const changed = templates[original.id] !== templateId || layoutChanged(document);
      item = { photo: original, document, templateId, changed, skipped: 0 };
    }
    const issues = photoContentIssues(item.photo, item.document);
    const blocking = issues.find((issue) => issue.blocking);
    const omissions = issues.filter((issue) => issue.missing && !issue.missing.fallback);
    if (blocking) item.issue = blocking.message;
    else if (omissions.length) item.issue = omissions.length + " 个水印缺少参数";
    if (item.issue) attention++;
    skipped += item.skipped;
    items.push(item);
  }
  const changes = items.filter((item) => item.changed);
  const samples = new Set<BatchItem>();
  const add = (item?: BatchItem) => {
    if (item && samples.size < 3) samples.add(item);
  };
  add(items.find((item) => item.issue || item.skipped));
  for (const direction of ["landscape", "portrait"]) {
    const matches = (item: BatchItem) => photoOrientation(item.photo) === direction;
    if (![...samples].some(matches)) add(changes.find(matches) ?? items.find(matches));
  }
  for (const item of items) {
    if (samples.size === 3) break;
    add(item);
  }
  return {
    changes,
    samples: [...samples],
    total: items.length,
    skipped,
    attention,
    template: operation.kind === "template" ? operation.template : undefined,
  };
}
