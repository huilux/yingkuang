import { projectFileLimit, projectPhotoLimit, projectRecord } from "./project-files.ts";
import type { SessionSnapshot } from "./session-storage";
import type { EditorDocument, PhotoAsset, TemplateRecord } from "./types";

export const recoveryLimit = 64 * 1024 * 1024;
export type Capacity = { project: number; recovery: number; count: number; diskAvailable?: number };

export function outputDiskRisk(availableBytes: number | undefined, estimatedPixels: number, format: "jpeg" | "png") {
  if (availableBytes === undefined || !Number.isFinite(availableBytes) || !Number.isFinite(estimatedPixels)) return;
  const bytesPerPixel = format === "png" ? 4 : 1;
  const requiredBytes = Math.ceil(Math.max(64 * 1024 * 1024, estimatedPixels * bytesPerPixel));
  return availableBytes < requiredBytes ? { availableBytes, requiredBytes } : undefined;
}

export function capacityRisk({project, recovery, count, diskAvailable}: Capacity) {
  const disk = diskAvailable === undefined ? 0 : Math.max(0, 1 - diskAvailable / (64 * 1024 * 1024));
  const usage = Math.max(project / projectFileLimit, recovery / recoveryLimit, count / projectPhotoLimit, disk);
  return usage > 1 ? "over" : usage >= 0.9 ? "near" : undefined;
}

const encoder = new TextEncoder();
const bytes = (value: unknown) => encoder.encode(JSON.stringify(value)).byteLength;

// Account for the real UTF-8 path keys, escaping and punctuation. Measure
// shared documents once without allocating two complete multi-MiB strings.
function measure(session: SessionSnapshot): Capacity {
  const memo = new WeakMap<EditorDocument, number>();
  let body = 0;
  for (const [path, doc] of Object.entries(session.documentsByPath ?? {})) {
    let size = memo.get(doc);
    if (size === undefined) {
      size = bytes(doc);
      memo.set(doc, size);
    }
    body += (body ? 1 : 0) + bytes(path) + 1 + size;
  }
  const shell = { ...session, documentsByPath: {} };
  const {name = "未命名项目", id = "0".repeat(36)} = session.projectInfo ?? {};
  return {
    count: session.paths.length,
    project: bytes(projectRecord(shell, name, id)) + body,
    recovery: bytes(shell) + body,
  };
}

type Change = { photo: PhotoAsset; document: EditorDocument; templateId?: string };
export function batchCapacity(current: SessionSnapshot, changes: readonly Change[]) {
  const documents = { ...current.documentsByPath };
  const overrides = { ...current.overridesByPath };
  const templates = { ...current.templateIdsByPath };
  for (const {photo, document, templateId} of changes) {
    if (!photo.path) continue;
    documents[photo.path] = document;
    if (templateId) templates[photo.path] = templateId;
    if (photo.overrides) overrides[photo.path] = photo.overrides;
    else delete overrides[photo.path];
  }
  return measure({ ...current, documentsByPath: documents, overridesByPath: overrides, templateIdsByPath: templates });
}

export function importCapacity(current: SessionSnapshot, selected: readonly string[], template: TemplateRecord) {
  // Before decoding we know the selection, not the orientation. Use the
  // larger layout and a conservative size for dimensions and source digests.
  const [layout] = Object.values(template.layouts).sort((a,b) => bytes(b) - bytes(a));
  const paths = new Set(current.paths);
  const next = {
    ...current, checkedPaths: [...(current.checkedPaths ?? [])],
    documentsByPath: { ...current.documentsByPath }, templateIdsByPath: { ...current.templateIdsByPath },
    dimensionsByPath: { ...current.dimensionsByPath }, sourceRevisionsByPath: { ...current.sourceRevisionsByPath },
  };
  const revision = "0".repeat(44);
  for (const path of selected) {
    if (paths.has(path)) continue;
    paths.add(path);
    next.checkedPaths.push(path);
    next.documentsByPath[path] = layout;
    next.templateIdsByPath[path] = template.id;
    next.dimensionsByPath[path] = { width: 99999, height: 99999 };
    next.sourceRevisionsByPath[path] = revision;
  }
  return measure({ ...next, paths:[...paths], activePath: next.activePath || selected[0] });
}
