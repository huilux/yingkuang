import { packLibrary, type DraftLibrary } from "./collage/library.ts";
import type { EditorDocument, ExportSettings, PhotoAsset } from "./types";
import type { ProjectInfo, SessionSnapshot } from "./session-storage";

export type WorkspaceSnapshotInput = {
  photos: readonly PhotoAsset[];
  checkedIds: readonly string[];
  documents: Record<string, EditorDocument>;
  activeId: string;
  activePath: string;
  activeDocument?: EditorDocument;
  saved: SessionSnapshot;
  /** Original selection order, including files still being inspected. */
  importOrder?: ReadonlyMap<string, number>;
  missingPhotos: readonly {path: string}[];
  templateByPhoto: Record<string, string>;
  exportSettings: ExportSettings;
  referenceEpoch: number;
  projectInfo?: ProjectInfo;
  collageLibrary?: DraftLibrary;
};

// Reuse the stable JSON fields, retaining the inline session format on disk.
export function encodeWorkspaceBody(snapshot: SessionSnapshot) {
  const { activePath, activeCollage, ...body } = snapshot;
  const prefix = JSON.stringify(body).slice(0, -1);
  return (position: Pick<SessionSnapshot, "activePath" | "activeCollage">) =>
    prefix + "," + JSON.stringify({ activePath: position.activePath ?? "", activeCollage: position.activeCollage }).slice(1);
}

/** Preserve current edits and unavailable originals in one workspace snapshot. */
export function captureWorkspaceSnapshot(input: WorkspaceSnapshotInput): SessionSnapshot {
  const {photos,checkedIds,documents,activeId,activePath,activeDocument,saved,missingPhotos,templateByPhoto,exportSettings,referenceEpoch,projectInfo} = input;
  const checked = new Set(checkedIds);
  const documentsByPath: Record<string, EditorDocument> = {};
  const overridesByPath: Record<string, PhotoAsset["overrides"]> = {};
  const templateIdsByPath: Record<string, string> = {};
  const dimensionsByPath: NonNullable<SessionSnapshot["dimensionsByPath"]> = {};
  const fileNamesByPath: Record<string,string> = {};
  const sourceRevisionsByPath: Record<string, string> = {};
  const cropsByPath: NonNullable<SessionSnapshot["cropsByPath"]> = {};
  const availablePaths = new Set(photos.map(photo => photo.path));
  const unavailable = missingPhotos.filter(item => !availablePaths.has(item.path));
  for (const { path } of unavailable) {
    if (saved.documentsByPath?.[path]) documentsByPath[path] = saved.documentsByPath[path];
    if (saved.overridesByPath?.[path]) overridesByPath[path] = saved.overridesByPath[path];
    if (saved.templateIdsByPath?.[path]) templateIdsByPath[path] = saved.templateIdsByPath[path];
    if (saved.dimensionsByPath?.[path]) dimensionsByPath[path] = saved.dimensionsByPath[path];
    if (saved.fileNamesByPath?.[path]) fileNamesByPath[path] = saved.fileNamesByPath[path];
    if (saved.sourceRevisionsByPath?.[path]) sourceRevisionsByPath[path] = saved.sourceRevisionsByPath[path];
    if (saved.cropsByPath?.[path]) cropsByPath[path] = saved.cropsByPath[path];
  }
  for (const photo of photos) {
    if (!photo.path) continue;
    if (documents[photo.id]) documentsByPath[photo.path] = photo.id===activeId ? activeDocument ?? documents[photo.id] : documents[photo.id];
    if (photo.overrides) overridesByPath[photo.path] = photo.overrides;
    if (templateByPhoto[photo.id]) templateIdsByPath[photo.path] = templateByPhoto[photo.id];
    dimensionsByPath[photo.path] = { width: photo.width, height: photo.height };
    if (photo.fileName && photo.fileName !== photo.path.replace(/\\/g,'/').split('/').pop()) fileNamesByPath[photo.path] = photo.fileName;
    if (photo.crop) cropsByPath[photo.path] = photo.crop;
    if (photo.sourceRevision) sourceRevisionsByPath[photo.path] = photo.sourceRevision;
  }
  const order = input.importOrder ?? new Map(saved.paths.map((path, index) => [path, index]));
  const paths = [...new Set([...photos.map(photo => photo.path).filter(Boolean), ...unavailable.map(item => item.path)])]
    .sort((a, b) => (order.get(a) ?? Number.MAX_SAFE_INTEGER) - (order.get(b) ?? Number.MAX_SAFE_INTEGER));
  const selected = new Set(photos.filter(photo => checked.has(photo.id) && photo.path).map(photo => photo.path));
  if (unavailable.length) {
    const previous = new Set(saved.checkedPaths);
    for (const item of unavailable) if (previous.has(item.path)) selected.add(item.path);
  }
  // Cache and decoder completion order must not affect a saved selection.
  // Preserve its exact sequence on reopen to avoid changing the project digest.
  // Selection is serialized in project order. Completion order and repeated
  // toggles must not create a false dirty state when a missing photo is mixed
  // into the selection.
  const checkedPaths = paths.filter(path => selected.has(path));
  const snapshot: SessionSnapshot = {
    paths,
    ...packLibrary(input.collageLibrary, paths),
    activePath,
    checkedPaths,
    documentsByPath,
    overridesByPath,
    templateIdsByPath,
    dimensionsByPath,
    ...(Object.keys(fileNamesByPath).length ? {fileNamesByPath} : {}),
    ...(Object.keys(sourceRevisionsByPath).length ? {sourceRevisionsByPath} : {}),
    cropsByPath,
    exportSettings,
    templateReferenceEpoch:referenceEpoch,
    ...(projectInfo?{projectInfo}:{}),
  };
  return snapshot;
}
