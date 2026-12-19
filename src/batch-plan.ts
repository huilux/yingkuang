import { synchronizeDocument, type BatchSyncOptions } from "./batch-sync.ts";
import { photoOrientation, templateLayoutFor } from "./editor-model.ts";
import { editableLayout, hasLayoutRules } from "./document-layout.ts";
import { photoContentIssues } from "./photo-issues.ts";
import { sameLayoutValue } from "./template-layout.ts";
import type { Capacity } from "./workspace-capacity";
import type { EditorDocument, PhotoAsset, TemplateRecord } from "./types";

export type BatchOperation =
  | { kind: "template"; template: TemplateRecord }
  | { kind: "canvas"; document: EditorDocument; templateId: string }
  | { kind: "custom"; document: EditorDocument; source: PhotoAsset; options: BatchSyncOptions };

export type BatchTargets = {
  photos: PhotoAsset[];
  documents: Record<string, EditorDocument>;
  templates: Record<string, string>;
  rawDocuments?: Record<string, EditorDocument>;
  resolve?: (document: EditorDocument, photo: PhotoAsset) => EditorDocument;
  prepare?: (document: EditorDocument, photo: PhotoAsset) => {document: EditorDocument};
  checkLayout?: (document: EditorDocument, photo: PhotoAsset) => Array<{layerId: string; message: string}>;
  capacity?: (changes: BatchItem[]) => Capacity | undefined;
  onSave?: () => void;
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
function createPlanner(
  { documents, templates, rawDocuments, resolve, prepare, capacity, checkLayout }: BatchTargets,
  operation: BatchOperation,
) {
  const items: BatchItem[] = [];
  let skipped = 0,
    attention = 0;
  function inspect(original: PhotoAsset) {
    const current = documents[original.id];
    if (!current) return;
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
      return !sameLayoutValue(prepare?.(candidate, original).document ?? resolve(candidate, original), current);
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
    if (item.changed && resolve && checkLayout &&
        operation.kind === "custom" && operation.options.position) {
      const before = checkLayout(resolve(current, original), original);
      const after = checkLayout(resolve(item.document, item.photo), item.photo);
      const old = new Set(before.map(issue => issue.layerId + ":" + issue.message));
      const collision = after.find(issue => !old.has(issue.layerId + ":" + issue.message));
      if (collision) {
        item.issue = item.issue || "同步后检测到排版冲突：" + collision.message;
        // Never commit a target whose projected result is already unsafe.
        item.changed = false;
        skipped++;
      }
    }
    const blocking = issues.find((issue) => issue.blocking);
    const omissions = issues.filter((issue) => issue.missing && !issue.missing.fallback);
    if (blocking) item.issue = blocking.message;
    else if (omissions.length) item.issue = omissions.length + " 个水印缺少参数";
    if (item.issue) attention++;
    skipped += item.skipped;
    // Populate the same immutable projection the editor will read on apply.
    if (item.changed && prepare && hasLayoutRules(item.document, item.photo)) prepare(item.document, item.photo);
    items.push(item);
  }
  return {
    inspect,
    samples: () => items.slice(0, 3),
    finish() {
      const plan = summarize(items, operation, skipped, attention);
      return { ...plan, capacity: plan.changes.length ? capacity?.(plan.changes) : undefined };
    },
  };
}

function summarize(items: BatchItem[], operation: BatchOperation, skipped: number, attention: number) {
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

export function planBatch(targets: BatchTargets, operation: BatchOperation) {
  const planner = createPlanner(targets, operation);
  for (const photo of targets.photos) planner.inspect(photo);
  return planner.finish();
}

export async function planBatchAsync(
  targets: BatchTargets,
  operation: BatchOperation,
  options: { signal: AbortSignal; onProgress?: (done: number, samples: BatchItem[]) => void },
) {
  const planner = createPlanner(targets, operation);
  const { photos } = targets;
  let start = performance.now(), lastUpdate = -Infinity;
  for (let index = 0; index < photos.length; index++) {
    if (options.signal.aborted) return;
    planner.inspect(photos[index]);
    const now = performance.now();
    if ((index + 1) % 64 !== 0 && now - start < 10) continue;
    if (now - lastUpdate >= 80) {
      options.onProgress?.(index + 1, planner.samples());
      lastUpdate = now;
    }
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    start = performance.now();
  }
  if (options.signal.aborted) return;
  return planner.finish();
}
