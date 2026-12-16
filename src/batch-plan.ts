import { synchronizeDocument, type BatchSyncOptions } from "./batch-sync.ts";
import { photoOrientation, templateLayoutFor } from "./editor-model.ts";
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
export function planBatch({ photos, documents, templates, rawDocuments }: BatchTargets, operation: Operation) {
  const items: BatchItem[] = [];
  let skipped = 0, attention = 0;
  for (const original of photos) {
    const current = documents[original.id];
    if (!current) continue;
    let item: BatchItem;
    if (operation.kind === "custom") {
      const result = synchronizeDocument(operation.document, current, operation.options,
        operation.source.overrides, original.overrides);
      const photo = operation.options.overrides && !sameLayoutValue(original.overrides ?? {}, result.overrides)
        ? { ...original, overrides: result.overrides } : original;
      item = { photo, document: result.document, changed: result.changed, skipped: result.skipped };
    } else {
      const templateId = operation.kind === "canvas" ? operation.templateId : operation.template.id;
      const document = operation.kind === "canvas" ? operation.document : templateLayoutFor(operation.template, original);
      if (!document) throw new Error("模板缺少可用布局");
      // A template was already applied if its unmeasured document matches.
      // Reflowed layer coordinates alone are not a new edit.
      const authored = rawDocuments?.[original.id];
      const unchanged = authored === document || sameLayoutValue(current, document) ||
        (authored !== current && sameLayoutValue(authored, document));
      const changed = templates[original.id] !== templateId || !unchanged;
      item = { photo: original, document, templateId, changed, skipped: 0 };
    }
    const issues = photoContentIssues(item.photo, item.document);
    const blocking = issues.find(issue => issue.blocking);
    const omissions = issues.filter(issue => issue.missing && !issue.missing.fallback);
    if (blocking) item.issue = blocking.message;
    else if (omissions.length) item.issue = omissions.length + " 个水印缺少参数";
    if (item.issue) attention++;
    skipped += item.skipped;
    items.push(item);
  }
  const changes = items.filter(item => item.changed);
  const samples = new Set<BatchItem>();
  const add = (item?: BatchItem) => { if (item && samples.size < 3) samples.add(item); };
  add(items.find(item => item.issue || item.skipped));
  for (const direction of ["landscape", "portrait"]) {
    const matches = (item: BatchItem) => photoOrientation(item.photo) === direction;
    if (![...samples].some(matches)) add(changes.find(matches) ?? items.find(matches));
  }
  for (const item of items) {
    if (samples.size === 3) break;
    add(item);
  }
  return { changes, samples: [...samples], total: items.length, skipped, attention,
    template: operation.kind === "template" ? operation.template : undefined };
}
