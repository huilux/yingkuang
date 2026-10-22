import type { EditorDocument, ExportSettings, PhotoAsset, TemplateRecord } from "./types";
import type { ProjectInfo, SessionSnapshot } from "./session-storage";

export type WorkspaceSnapshotInput = {
  photos: readonly PhotoAsset[];
  checkedIds: readonly string[];
  documents: Record<string, EditorDocument>;
  activeId: string;
  activePath: string;
  activeDocument?: EditorDocument;
  saved: SessionSnapshot;
  missingPhotos: readonly {path: string}[];
  templateByPhoto: Record<string, string>;
  templateSnapshotByPhoto: Record<string, string>;
  templateSnapshots: Record<string, TemplateRecord>;
  exportSettings: ExportSettings;
  referenceEpoch: number;
  projectInfo?: ProjectInfo;
};

/** Preserve unavailable originals and prune unused project snapshots in one place. */
export function captureWorkspaceSnapshot(input: WorkspaceSnapshotInput): SessionSnapshot {
  const {photos,checkedIds,documents,activeId,activePath,activeDocument,saved,missingPhotos,templateByPhoto,templateSnapshotByPhoto,templateSnapshots,exportSettings,referenceEpoch,projectInfo} = input;
  const checked = new Set(checkedIds);
  const documentsByPath: Record<string, EditorDocument> = {};
  const overridesByPath: Record<string, PhotoAsset["overrides"]> = {};
  const templateIdsByPath: Record<string, string> = {};
  const dimensionsByPath: NonNullable<SessionSnapshot["dimensionsByPath"]> = {};
  const fileNamesByPath: Record<string,string> = {};
  const cropsByPath: NonNullable<SessionSnapshot["cropsByPath"]> = {};
  const templateSnapshotByPath: Record<string,string> = {};
  const availablePaths = new Set(photos.map(photo => photo.path));
  const unavailable = missingPhotos.filter(item => !availablePaths.has(item.path));
  for (const { path } of unavailable) {
    if (saved.documentsByPath?.[path]) documentsByPath[path] = saved.documentsByPath[path];
    if (saved.overridesByPath?.[path]) overridesByPath[path] = saved.overridesByPath[path];
    if (saved.templateIdsByPath?.[path]) templateIdsByPath[path] = saved.templateIdsByPath[path];
    if (saved.dimensionsByPath?.[path]) dimensionsByPath[path] = saved.dimensionsByPath[path];
    if (saved.fileNamesByPath?.[path]) fileNamesByPath[path] = saved.fileNamesByPath[path];
    if (saved.cropsByPath?.[path]) cropsByPath[path] = saved.cropsByPath[path];
    if (saved.templateSnapshotByPath?.[path])templateSnapshotByPath[path]=saved.templateSnapshotByPath[path];
  }
  for (const photo of photos) {
    if (!photo.path) continue;
    if (documents[photo.id]) documentsByPath[photo.path] = photo.id===activeId ? activeDocument ?? documents[photo.id] : documents[photo.id];
    if (photo.overrides) overridesByPath[photo.path] = photo.overrides;
    if (templateByPhoto[photo.id]) templateIdsByPath[photo.path] = templateByPhoto[photo.id];
    dimensionsByPath[photo.path] = { width: photo.width, height: photo.height };
    if (photo.fileName && photo.fileName !== photo.path.replace(/\\/g,'/').split('/').pop()) fileNamesByPath[photo.path] = photo.fileName;
    if (photo.crop) cropsByPath[photo.path] = photo.crop;
    if(templateSnapshotByPhoto[photo.id])templateSnapshotByPath[photo.path]=templateSnapshotByPhoto[photo.id];
  }
  const usedSnapshots = new Set(Object.values(templateSnapshotByPath));
  const order = new Map(saved.paths.map((path, index) => [path, index]));
  const paths = [...new Set([...photos.map(photo => photo.path).filter(Boolean), ...unavailable.map(item => item.path)])]
    .sort((a, b) => (order.get(a) ?? Number.MAX_SAFE_INTEGER) - (order.get(b) ?? Number.MAX_SAFE_INTEGER));
  const snapshot: SessionSnapshot = {
    paths,
    activePath,
    checkedPaths: [...photos.filter(photo => checked.has(photo.id)).map(photo => photo.path), ...unavailable.filter(item => saved.checkedPaths?.includes(item.path)).map(item => item.path)],
    documentsByPath,
    overridesByPath,
    templateIdsByPath,
    dimensionsByPath,
    ...(Object.keys(fileNamesByPath).length ? {fileNamesByPath} : {}),
    cropsByPath,
    exportSettings,
    templateReferenceEpoch:referenceEpoch,
    ...(Object.keys(templateSnapshotByPath).length?{templateSnapshotByPath,templateSnapshots:Object.fromEntries(Object.entries(templateSnapshots).filter(([key])=>usedSnapshots.has(key)))}:{}),
    ...(projectInfo?{projectInfo}:{}),
  };
  return snapshot;
}
