import { inspectPhotoPaths, type CachedIndices, type InspectPhoto, type InspectReport } from "./photo-inspection";
import { migrateNavigationDigest } from "./project-files";
import { migrateSessionTemplateReferences, parseSession, type SessionSnapshot } from "./session-storage";
import { documentFromTemplate } from "./template-library";
import type { TemplateReferenceMigration } from "./template-references";
import type { EditorDocument, PhotoAsset, TemplateRecord } from "./types";

// Keep the edits with their previous original until the user explicitly
// confirms a replacement. Older records have no version and migrate on save.
export function checkRecoveredPhotos(report: InspectReport, saved: SessionSnapshot): InspectReport {
  if (!saved.sourceRevisionsByPath) return report;
  const failures = [...report.failures];
  const items = report.items.filter(photo => {
    const expected = saved.sourceRevisionsByPath?.[photo.path];
    if (!expected || expected === photo.sourceRevision) return true;
    failures.push({ path: photo.path, reason: "原图已变化，请重新定位并确认照片后再恢复编辑。" });
    return false;
  });
  return { items, failures };
}

export function restorePhoto(item: PhotoAsset, saved: SessionSnapshot): PhotoAsset {
  return {
    ...item,
    fileName: saved.fileNamesByPath?.[item.path] ?? item.fileName,
    overrides: saved.overridesByPath?.[item.path],
    crop: saved.cropsByPath?.[item.path],
  };
}

type RecoveredBatch = {
  photos: PhotoAsset[];
  documents: Record<string, EditorDocument>;
  templateIds: Record<string, string>;
  checkedIds: string[];
  firstId?: string;
  order: ReadonlyMap<string, number>;
  failures: InspectReport["failures"];
};

type Recovery = {
  read: () => Promise<string | null>;
  inspect: InspectPhoto;
  cachedIndices?: CachedIndices;
  catalogue: () => { templates: TemplateRecord[]; defaultId: string; migrations: TemplateReferenceMigration[] };
  cancelled: () => boolean;
  init: (session: SessionSnapshot) => void;
  publish: (batch: RecoveredBatch) => void;
  progress: (done: number, total: number) => void;
};

// Publish the active photo immediately, then coalesce incremental results.
// Only a complete recovery permits the caller to resume automatic saves.
export async function restoreWorkspace(options: Recovery) {
  const { cancelled, catalogue } = options;
  const source = await options.read();
  if (cancelled()) return;
  const session = parseSession(source);
  const migrated = session.projectInfo?.savedDigest
    ? await migrateNavigationDigest(session).catch(() => session)
    : session;
  if (cancelled()) return;
  const saved = migrateSessionTemplateReferences(migrated, catalogue().migrations);
  options.init(saved);

  const paths = [...new Set(saved.paths)];
  const order = new Map(paths.map((path, index) => [path, index]));
  const checked = new Set(saved.checkedPaths);
  let restored = 0, failed = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const pending: InspectReport[] = [];

  function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (cancelled() || !pending.length) return;
    const { templates, defaultId, migrations } = catalogue();
    // An update may have replaced template references while files were loading.
    const current = migrateSessionTemplateReferences(saved, migrations);
    const photos: PhotoAsset[] = [];
    const documents: Record<string, EditorDocument> = {};
    const templateIds: Record<string, string> = {};
    const failures: InspectReport["failures"] = [];
    for (const report of pending.splice(0)) {
      failures.push(...report.failures);
      for (const item of report.items) {
        const photo = restorePhoto(item, saved);
        const id = current.templateIdsByPath?.[photo.path] ?? current.activeTemplate ?? defaultId;
        const original = saved.documentsByPath?.[photo.path];
        const template = templates.find(entry => entry.id === id) ?? templates[0];
        documents[photo.id] = original ?? documentFromTemplate(template, photo);
        templateIds[photo.id] = original ? id : template.id;
        photos.push(photo);
      }
    }
    options.publish({
      photos, documents, templateIds, failures, order,
      firstId: restored === 0 ? photos[0]?.id : undefined,
      checkedIds: photos.filter(photo => checked.has(photo.path)).map(photo => photo.id),
    });
    restored += photos.length;
    failed += failures.length;
  }

  try {
    await inspectPhotoPaths(paths, async (path, preserve) => checkRecoveredPhotos(await options.inspect(path, preserve), saved), {
      activePath: saved.activePath,
      cachedIndices: options.cachedIndices,
      cancelled,
      onResult(report) {
        pending.push(report);
        if (!restored && report.items.length) flush();
        else timer ??= setTimeout(flush, 50);
      },
      onProgress: options.progress,
    });
    if (cancelled()) return;
    flush();
    return { restored, failed, interrupted: saved.importProgress };
  } finally {
    clearTimeout(timer);
  }
}
