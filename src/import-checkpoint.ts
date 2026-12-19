import { parseSession, type SessionSnapshot } from "./session-storage.ts";

// One verified base plus at most one patch. Every patch describes the entire
// current photo order and all edits relative to the same immutable base.
export type ImportBase = { id: string; documents: SessionSnapshot["documentsByPath"]; bytes: number };

export function importPatch(base: ImportBase, snapshot: SessionSnapshot): string | undefined {
  if (!base.documents || !snapshot.documentsByPath || !snapshot.importProgress) return;
  const documents = snapshot.documentsByPath;
  // Rebase on deletion, replacement of the workspace, or large batch edits.
  if (Object.keys(base.documents).some(path => !Object.prototype.hasOwnProperty.call(documents, path))) return;
  const changes: typeof documents = {};
  let changed = 0, reused = 0;
  for (const [path, doc] of Object.entries(documents)) {
    if (doc === base.documents[path]) {
      reused++;
      continue;
    }
    if (++changed > 64) return;
    changes[path] = doc;
  }
  if (!reused) return;
  const source = JSON.stringify({ ...snapshot, documentsByPath: changes, importBase: base.id });
  // Fall back to the full snapshot if the combined size might exceed its limit.
  if (new TextEncoder().encode(source).length + base.bytes > 64 * 1024 * 1024) return;
  return source;
}

export function applyImportPatch(id: string, source: string, patch: string): string {
  const changes = parseSession(patch);
  if (!changes.importProgress || changes.importBase !== id || !changes.documentsByPath) {
    throw Error("导入检查点与工作记录不匹配");
  }
  const original = parseSession(source);
  const paths = new Set(changes.paths);
  if (original.importBase || original.paths.some(path => !paths.has(path))) {
    throw Error("导入检查点缺少原有照片");
  }
  const result = { ...changes, documentsByPath: { ...original.documentsByPath, ...changes.documentsByPath } };
  delete result.importBase;
  return JSON.stringify(result);
}
