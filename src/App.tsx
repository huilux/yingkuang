import { dimensions, pixelCount, pixelLabel, pixelDetail } from "./pixels";
import { flushSync } from "react-dom";
import { NumberField } from "./NumberField";
import { protectedFields } from "./workspace/missing-metadata";
import { IssueReviewBar } from "./workspace/IssueReviewBar";
import type { CheckCursor } from "./workspace/photo-checks";
import { BatchSyncDialog } from "./BatchSyncDialog";
import { ProjectDialog } from "./ProjectDialog";
import appIcon from "../src-tauri/icons/128x128.png";
import { documentPreviewImage } from "./TemplatePreview";
import { FillMetadata } from "./workspace/FillMetadata";
import { FrameInspector } from "./workspace/FrameInspector";
import { makeDeliveryProof } from "./delivery-proof";
import { DeliveryProof, ProofVariant } from "./workspace/DeliveryProof";
import { ExportWarnings } from "./workspace/ExportWarnings";
import { OutputPath } from "./workspace/OutputPath";
import { applyTemplateMode, deriveOppositeOrientationLayout, sameLayoutValue } from "./template-layout";
import { draftSuffix, readCollage, unpackLibrary, type DraftEntry, type DraftLibrary } from "./collage/library";
import type { CollageMemory } from "./collage/memory";
import { isPrintableMark, orderedPhotos, pageCapacity, sheetSignature, type Composition } from "./collage/geometry";
import { planSheet } from "./collage/source-layout";
import { buildContactSheetJobs, contactSheetDocument, type ContactSheetLayout } from "./contact-sheet";
import { CompressionPreview, type CompressionPreviewResult } from "./CompressionPreview";
import { PhotoFilterFields } from "./PhotoFilters";
import { matchRelocationPaths, projectDependencies, resolveProjectLocations, validateRelocationDimensions } from "./project-migration";
import { prepareCellDocument, prepareExportDocument } from "./browser-export-text";
import { isGraphicSource, isNonTextSource } from "./layer-graphics";
import { BatchTemplateDialog } from "./BatchReview";
import type { BatchPlan } from "./batch-plan";
import { InterfaceSettingsButton, InterfaceSettingsDialog, useInterfaceSettings } from "./InterfaceSettings";
import { HistoryDialog } from "./workspace/HistoryDialog";
import { EditHistory, describeEdit, moveWorkspaceHistory, retainHistoryPhotos, type HistoryEntry } from "./edit-history";
import { createSessionStore, sessionWriteError } from "./session-snapshots";
import { captureWorkspaceSnapshot, encodeWorkspaceBody } from "./workspace-snapshot";
import { CloseDialog } from "./CloseDialog";
import { closeProtectedWindow, useWindowClose } from "./use-window-close";
import { ThemeControl, useTheme } from "./ThemeControl";
import { PersonalProfileDialog } from "./PersonalProfileDialog";
import { PersonalProfileContext, usePersonalProfile } from "./use-personal-profile";
import { profileFields } from "./personal-profile";
import { CropLoading } from "./CropLoading";
import { WindowChrome } from "./WindowChrome";
import { SelectControl } from "./SelectControl";
import { lazy, Suspense, useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import { createWorkspaceDigest, encodePhotoProject, migrateNavigationDigest, parsePhotoProject, projectDigest, projectFilePath, readRecentProjects, recentProjectsKey, savedProjectDigest, type PhotoProject } from "./project-files";
import { inspectPhotoBatches, inspectPhotoPaths, type InspectReport } from "./photo-inspection";
import { PhotoList } from "./PhotoList";
import { PhotoName } from "./workspace/PhotoName";
import { ConfirmLayoutPaste, PhotoMenu, photoMenuPoint, type CopiedLayout, type MenuPoint } from "./workspace/PhotoMenu";
import { PhotoFilmstrip, FocusNavigation } from "./PhotoFilmstrip";
import { WatermarkLayers } from "./WatermarkLayers";
import { createProfiledPhotos } from "./profiled-photos";
import { CommandTrigger, CommandPalette } from "./workspace/CommandPalette";
import type { Actions } from "./workspace/commands";
import { KeyboardHelp } from "./KeyboardHelp";
import { importDirectoryKey, readImportDirectory, selectedImportDirectory } from "./import-location";
import { usePhotoDrop } from "./use-photo-drop";
import { cropPixels } from "./photo-crop";
import {
  ArrowCounterClockwise,
  ArrowClockwise,
  ClockCounterClockwise,
  CaretRight,
  CaretUp,
  CaretDown,
  Copy,
  DownloadSimple,
  DotsThree,
  Eye,
  FloppyDisk,
  FolderSimple,
  FolderOpen,
  SidebarSimple,
  ImageSquare,
  Keyboard,
  Crop,
  Info,
  CaretLeft,
  Signature,
  SquaresFour,
  Trash,
  Funnel,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { EditorWorkspace } from "./EditorWorkspace";
import { migrateSessionTemplateReferences, parseSession, relocateSessionPaths, type ProjectInfo, type SessionSnapshot } from "./session-storage";
import {appendTemplateReferenceMigration,templateReferenceEpoch} from "./template-references";
import { Modal } from "./Modal";
import { ResultPreview } from "./ResultPreview";
import { emptyPhotoFilter, filterPhotos, photoFilterActive, type PhotoFilter } from "./photo-filter";
import { ExportElapsed } from "./ExportElapsed";
import { StorageRecoveryDialog, type StorageRecovery } from "./StorageRecoveryDialog";
import { TemplateBrowser, TemplateSummary, type TemplateView } from "./workspace/TemplateBrowser";
import { Welcome } from "./workspace/Welcome";
import { ImportNotice, ImportProgress, ImportReport, type ImportSummary } from "./workspace/ImportReport";
import { reviewSets, type ReviewRange } from "./photo-scope";
import { SourceReview } from "./workspace/SourceReview";
import { HeaderImport } from "./workspace/HeaderImport";
import { PhotoGrid, type GridPosition } from "./workspace/PhotoGrid";
import { ShotSummary, ShotDetails } from "./workspace/ShotDetails";
import { Status } from "./workspace/Status";
import { usePhotoSelection } from "./workspace/usePhotoSelection";
import { useWorkspaceShortcuts } from "./workspace/useWorkspaceShortcuts";
import { WorkspaceTabs, PanelDivider } from "./workspace/WorkspaceTools";
import type { UiPreferences } from "./ui-preferences";
import { builtInDefaultTemplateId, type BuiltInTemplateCatalog } from "./builtin-template-catalog";
import {useTemplateUpdates} from "./use-template-updates";
import { useTemplateSources } from "./use-template-sources";
import { mergeTemplatesWithSources, sourceDefaultPending } from "./template-sources";
import type { EditorCanvasHandle } from "./EditorCanvas";
import { LayerInspector, type LayerView } from "./LayerInspector";
import { SliderRow, Segmented } from "./EditorControls";
import { moveSelection, type AlignReference, type ArrangeAction, type LayerPatch } from "./selection-model";
import { groupLayers, groupMembers, pruneLayerGroups, selectGroupedLayer, selectedGroup, selectionLocked, ungroupLayers } from "./layer-groups";
import { commitArrangement, editableLayout, pruneLayoutRules, releaseLayoutRules } from "./document-layout";
import { reorientBrowserTemplateDocument, resolveBrowserLayout, resolveEditableBrowserLayout, setBrowserDistributionRange, useDocumentLayouts } from "./browser-layout";
import { ensureFontsLoaded, fontSnapshot, subscribeFonts } from "./font-library";
import { isVisible } from "./canvas-camera";
import { retainBrowserPhoto, releaseBrowserPhoto, releaseBrowserPhotos } from "./use-editor-photo";
import {
  builtInTemplates,
  calculateGeometry,
  cloneDocument,
  createDefaultDocument,
  nextLayer,
  createCaptionDraft,
  photoOrientation,
} from "./editor-model";
import { maxTemplateNameLength, templateNameError, copyTemplateName, defaultTemplateKey, documentFromTemplate, importTemplates, readDefaultTemplateId, readTemplateLibrary, rebaseTemplateLibrary, serializeUserTemplates, templatesKey, type ImportDecision } from "./template-library";
import { pruneTemplatePreferences, readTemplatePreferences, recordRecentTemplate, remapTemplatePreferences, saveTemplatePreferences, toggleFavoriteTemplate } from "./template-organization";
import type { TemplateMetaPatch } from "./TemplateManager";
import { buildExportPlan, createExportRequest, retryExportRequest, formatElapsed, type ExportIssue } from "./export-workflow";
import { buildPresetBatch, type ExportJob } from "./export-presets";
import { ExportPresetControls, useExportPresets } from "./ExportPresetControls";
import { runExportBatch } from "./export-batch";
import type {
  EditorDocument,
  ExportPreflight,
  ExportProgress,
  ExportSettings,
  ExportSummary,
  LayerSource,
  MetadataKey,
  PhotoMetadata,
  PhotoAsset,
  PhotoCrop,
  TemplateRecord,
  WatermarkLayer,
} from "./types";
import "./App.css";
import "./styles/workspace.css";
import "./styles/filmstrip.css";
import "./styles/inspector.css";
import "./styles/welcome.css";
import "./styles/grid.css";
import "./styles/rail.css";
import "./styles/dialogs.css";
import "./styles/parameter-picker.css";
import "./styles/motion.css";
import "./styles/choices.css";
import { useDisclosureMotion } from "./workspace/panel-motion";
import { prepareReframe, leaveProof, preparePhotoEdit, preparePhotoRoute } from "./workspace/motion";

const TemplateManager = lazy(() => import("./TemplateManager").then(module => ({ default: module.TemplateManager })));
const ContactSheetDialog = lazy(() => import("./ContactSheetDialog").then(module => ({ default: module.ContactSheetDialog })));
const PhotoIssuesDialog = lazy(() => import("./PhotoIssuesDialog").then(module => ({ default: module.PhotoIssuesDialog })));
const CropEditor = lazy(() => import("./CropEditor"));

const isNative = "__TAURI_INTERNALS__" in window;
const startEmpty = isNative || new URLSearchParams(window.location.search).has("welcome");
const sessionKey = "yingkuang-session-v2";
const emptyExportBatch: ReturnType<typeof buildPresetBatch> = {jobs:[],plans:[],jobIssues:[],issues:[],plan:{items:[],issues:[],sampleFileName:"",sampleDimensions:"",estimatedPixels:0}};
// GTK file filters use case-sensitive globs; camera extensions often arrive uppercase.
const imageExtensions = ["jpg", "jpeg", "png"].flatMap(extension =>
  Array.from({ length: 2 ** extension.length }, (_, mask) =>
    [...extension].map((letter, index) => mask & (1 << index) ? letter.toUpperCase() : letter).join("")));


const demoPhoto: PhotoAsset = {
  id: "demo-pana9448",
  path: "",
  fileName: "映框示例-v1.jpg",
  width: 1920,
  height: 1280,
  megapixels: 2.4576,
  thumbnailDataUrl: "/demo.jpg",
  metadata: {
    make: "LUMIX",
    model: "DC-S5M2",
    camera: "LUMIX DC-S5M2",
    lens: "LUMIX S 50mm F1.8",
    focalLength: "50mm",
    aperture: "f/2.8",
    shutter: "1/1600s",
    iso: "ISO100",
    capturedAt: "2026:08:22",
  },
};

const defaultExport: ExportSettings = {
  directory: "",
  format: "jpeg",
  quality: 92,
  size: "original",
  longEdge: 6000,
  noUpscale: false,
  metadata: "basic",
  includeGps: false,
  range: "selected",
  suffix: "-相框",
  suffixMode: "template",
  collision: "number",
  pngCompression: "standard",
};

type LoadState = "idle" | "loading" | "error";
type InspectorTab = "template" | "frame" | "watermark";
type LibraryTab = "template" | "elements";
type Orientation = "landscape" | "portrait";
type PreparedProject = {project:PhotoProject;path:string;photos:PhotoAsset[];failures:InspectReport["failures"]};
type ProjectSwitch = {kind:"open";prepared:PreparedProject} | {kind:"new";name:string};

const exportStageLabels: Record<ExportProgress["stage"], string> = {
  preflight: "正在预检文件与输出设置",
  preparing: "正在准备照片",
  rendering: "正在渲染相框与水印",
  encoding: "正在编码成品",
  metadata: "正在整理元数据",
  finishing: "正在完成文件",
  "completed-item": "已完成当前照片",
};

function formatPixels(photo: PhotoAsset) {
  const crop = cropPixels(photo);
  return `${pixelDetail(crop)}${photo.crop ? " · 裁切后" : ""}`;
}

function initialDocuments() {
  return startEmpty ? {} : { [demoPhoto.id]: createDefaultDocument() };
}

function App() {
  const exportDirectoryId = useId();
  const projectSaveStatusId = useId();
  const exportBody = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const transactionStart = useRef<HistoryEntry | null>(null);
  const currentDocument = useRef<EditorDocument | undefined>(undefined);
  const [history] = useState(() => new EditHistory<HistoryEntry>());
  const [showHistory, setShowHistory] = useState(false);
  const [historyRevision, setHistoryRevision] = useState(0);
  const personalProfile = usePersonalProfile();
  const interfaceSettings = useInterfaceSettings();
  const appearance = useTheme();
  const ui = interfaceSettings.value;
  const [importSummary, setImportSummary] = useState<ImportSummary>();
  const [showImportReport, setShowImportReport] = useState(false);
  const [reviewPhoto, setReviewPhoto] = useState<PhotoAsset>();
  const [changedPaths, setChangedPaths] = useState<string[]>([]);
  const [excludedPaths, setExcludedPaths] = useState<string[]>([]);
  const [reviewExport, setReviewExport] = useState<ReviewRange>();
  const [proofKey, setProofKey] = useState<string>();
  const [reviewPhotoId, setReviewPhotoId] = useState<string>();
  const [previewRange, setPreviewRange] = useState<ReviewRange>("all");
  const [previewPresetId, setPreviewPresetId] = useState("");
  const [focusMode, setFocusMode] = useState(false);
  const [browse, setBrowse] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [tileSize, setTileSize] = useState(245);
  const [captionDraft, setCaptionDraft] = useState<{ photoId:string; layer:WatermarkLayer } | null>(null);
  const [contentFocus, setContentFocus] = useState(0);
  const interfaceStyle = {
    "--ui-text-scale": ui.textScale,
    "--library-width": `${ui.libraryWidth}px`,
    "--inspector-width": `${ui.inspectorWidth}px`,
    "--strip-height": ui.filmstripHeight ? `${ui.filmstripHeight}px` : undefined,
  } as CSSProperties;
  const profile = useMemo(() => profileFields(personalProfile.profile), [personalProfile.profile]);
  const welcomeSample = useMemo(() => ({ ...demoPhoto, profile }), [profile]);
  const [sourcePhotos, setPhotos] = useState<PhotoAsset[]>(startEmpty ? [] : [demoPhoto]);
  const [withProfile]=useState(createProfiledPhotos);
  const photos = useMemo(() => withProfile(sourcePhotos,profile), [sourcePhotos,profile,withProfile]);
  const [showPersonalProfile,setShowPersonalProfile] = useState<boolean|"marks">(false);
  const [photoFilter, setPhotoFilter] = useState<PhotoFilter>(emptyPhotoFilter);
  const [activeId, setActiveId] = useState(startEmpty ? "" : demoPhoto.id);
  const [checkedIds, setCheckedIds] = useState<string[]>(startEmpty ? [] : [demoPhoto.id]);
  const [rawDocuments, setDocuments] = useState<Record<string, EditorDocument>>(initialDocuments);
  const { documents, editableDocuments, fontRevision } = useDocumentLayouts(rawDocuments, photos);
  const [initialLibrary] = useState(readTemplateLibrary);
  const templateWriteBlocked = useRef(!initialLibrary.canPersist);
  const [templates, setTemplates] = useState<TemplateRecord[]>(initialLibrary.templates);
  const [officialCatalog,setOfficialCatalog] = useState(initialLibrary.catalog);
  const [overrideBases,setOverrideBases] = useState(initialLibrary.overrideBases);
  const [preferredTemplateId, setDefaultTemplateId] = useState(() =>
    readDefaultTemplateId(initialLibrary.templates, initialLibrary.catalog, initialLibrary.referenceMap));
  const templateReferences = useRef(initialLibrary.referenceMigrations);
  const localTemplatesRef=useRef(templates);localTemplatesRef.current=templates;
  const templateSources = useTemplateSources();
  const allTemplates = useMemo(
    () => mergeTemplatesWithSources(templates, templateSources.syncedTemplates),
    [templates, templateSources.syncedTemplates],
  );
  const templatesRef=useRef(allTemplates);templatesRef.current=allTemplates;
  // A missing source cache changes what we can apply, not what the user chose.
  const defaultTemplateId = useMemo(() => allTemplates.some(item => item.id === preferredTemplateId)
    ? preferredTemplateId : builtInDefaultTemplateId(officialCatalog),
    [allTemplates, preferredTemplateId, officialCatalog]);
  const defaultTemplateRef = useRef(defaultTemplateId);
  defaultTemplateRef.current = defaultTemplateId;
  useEffect(() => {
    if (!templateSources.ready || preferredTemplateId === defaultTemplateId ||
        sourceDefaultPending(preferredTemplateId, templateSources.sources)) return;
    setDefaultTemplateId(defaultTemplateId);
  }, [templateSources.ready, templateSources.sources, preferredTemplateId, defaultTemplateId]);
  const [templateByPhoto, setTemplateByPhoto] = useState<Record<string, string>>(startEmpty ? {} : { [demoPhoto.id]: builtInDefaultTemplateId() });
  const [projectInfo,setProjectInfo] = useState<ProjectInfo>();
  const [projectDirty,setProjectDirty] = useState(false);
  const [closeDialog, setCloseDialog] = useState<"dirty" | "busy" | "recovery">();
  const [closeSaving, setCloseSaving] = useState(false);
  const [closeAfterWork, setCloseAfterWork] = useState(false);
  const [closeError, setCloseError] = useState("");
  const closeOperation = useRef(false);
  const sessionPersistError = useRef("");
  const [sessionStore] = useState(() => createSessionStore(sessionKey, invoke));
  const [workspaceDigest] = useState(createWorkspaceDigest);
  const lastRecovery = useRef<{
    snapshot: SessionSnapshot;
    encode: ReturnType<typeof encodeWorkspaceBody>;
  } | null>(null);
  const [snapshotSaving, setSnapshotSaving] = useState(false);
  const [showProjectDialog,setShowProjectDialog] = useState(false);
  const [quickSaveFailed, setQuickSaveFailed] = useState(false);
  const [projectBusy,setProjectBusy] = useState(false);
  const [projectReading,setProjectReading] = useState(false);
  const [workspaceEpoch,setWorkspaceEpoch] = useState(0);
  const overviewScroll = useRef<GridPosition | undefined>(undefined);
  useLayoutEffect(() => { overviewScroll.current = undefined; }, [workspaceEpoch, photoFilter]);
  const projectFonts=useSyncExternalStore(subscribeFonts,fontSnapshot);
  const [directoryRelink,setDirectoryRelink]=useState<{pairs:{oldPath:string;photo:PhotoAsset}[];unresolved:number}>();
  const [projectStatus,setProjectStatus] = useState("");
  const projectCancelRequested=useRef(false);
  const [projectError,setProjectError] = useState("");
  const [pendingProjectSwitch,setPendingProjectSwitch] = useState<ProjectSwitch>();
  const [recentProjects,setRecentProjects] = useState(readRecentProjects);
  const recentProjectsRef=useRef(recentProjects);recentProjectsRef.current=recentProjects;
  const [selectedLayerIds, setSelectedLayerIds] = useState<string[]>([]);
  const [editingGroupId, setEditingGroupId] = useState<string>();
  useEffect(() => { setEditingGroupId(undefined); }, [activeId]);
  const editorRef = useRef<EditorCanvasHandle>(null);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [showBatchSync, setShowBatchSync] = useState(false);
  const [showPhotoIssues, setShowPhotoIssues] = useState(false);
  const [reviewCursor, setReviewCursor] = useState<CheckCursor>();
  const [loadState, setLoadState] = useState<LoadState>("idle");
  const [{ message, messageId }, setMessage] = useReducer(
    (previous: { message: string; messageId: number }, message: string) =>
      ({ message, messageId: previous.messageId + 1 }),
    { message: "", messageId: 0 },
  );
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("frame");
  const [libraryTab, setLibraryTab] = useState<LibraryTab>("template");
  const [showTemplateDialog, setShowTemplateDialog] = useState(false);
  const [pendingTemplate, setPendingTemplate] = useState<TemplateRecord>();
  const [showTemplateManager, setShowTemplateManager] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [showExport, setShowExport] = useState(false);
  const [exportTab, setExportTab] = useState<"image" | "naming">("image");
  const exportScroll=useRef({image:0,naming:0});
  useLayoutEffect(()=>{
    const area=exportBody.current?.querySelector<HTMLElement>(".export-main");
    if(!showExport){exportScroll.current={image:0,naming:0};return}
    if(area)area.scrollTop=exportScroll.current[exportTab];
  },[showExport,exportTab]);
  const [showCrop, setShowCrop] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [templateView, setTemplateView] = useState<TemplateView>({ source: "all", rows: false });
  const [initialPrefs] = useState(readTemplatePreferences);
  // Only this launch's collisions move favorites. On later launches the old ID
  // can intentionally refer to the new official template.
  const [templatePrefs, setTemplatePrefs] = useState(() =>
    remapTemplatePreferences(initialPrefs, initialLibrary.referenceMap),
  );
  useEffect(() => {
    if (templatePrefs !== initialPrefs) saveTemplatePreferences(templatePrefs);
  }, [templatePrefs, initialPrefs]);
  function handleToggleFavoriteTemplate(id: string) {
    setTemplatePrefs(current => toggleFavoriteTemplate(current, id));
  }
  const frameScroll = useRef(0);
  const [linkedMargins, setLinkedMargins] = useState(false);
  const [previewStart, setPreviewStart] = useState<string>();
  const [photoMenu, setPhotoMenu] = useState<MenuPoint>();
  const [copiedLayout, setCopiedLayout] = useState<CopiedLayout>();
  const [pendingPaste, setPendingPaste] = useState<string>();
  const [showCommands,setShowCommands]=useState(false);
  const [showKeyboardHelp, setShowKeyboardHelp] = useState(false);
  const [startPreviewFullscreen, setStartPreviewFullscreen] = useState(false);
  const [previewFullscreen, setPreviewFullscreen] = useState(false);
  const appShell = useRef<HTMLDivElement>(null);
  useDisclosureMotion(appShell);
  const layerView = useRef<LayerView>({ tab:"common",common:0,layout:0,focus:0 });
  const [pendingRemoval, setPendingRemoval] = useState<{ ids: string[]; missingPaths: string[] } | null>(null);
  const [exportSettings, setExportSettings] = useState(defaultExport);
  const exportPresets = useExportPresets();
  const [selectedExportPresets,setSelectedExportPresets] = useState<string[]>([]);
  const [exportRunning, setExportRunning] = useState(false);
  const [exportStartedAt, setExportStartedAt] = useState(0);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [showContactSheet,setShowContactSheet]=useState(false);
  const [collageLibrary, setCollageLibrary] = useState<DraftLibrary>({entries:[]});
  const collageDraft = useRef<CollageMemory | undefined>(undefined);
  const collageFlush = useRef<(() => boolean) | undefined>(undefined);
  const librarySnapshot = useRef(collageLibrary);
  const scheduledLibrary = useRef(collageLibrary);
  librarySnapshot.current = collageLibrary;
  useEffect(() => {
    collageDraft.current = undefined;
    setReviewCursor(undefined);
    setCopiedLayout(undefined);
    setPhotoMenu(undefined);
    setPendingPaste(undefined);
    setLinkedMargins(false);
    frameScroll.current = 0;
  }, [workspaceEpoch]);
  const [compressionBusy,setCompressionBusy]=useState(false);
  const [exportResult, setExportResult] = useState<ExportSummary | null>(null);
  const [exportIssues, setExportIssues] = useState<ExportIssue[]>([]);
  const [exportChecking, setExportChecking] = useState(false);
  const [exportCancelling, setExportCancelling] = useState(false);
  const [sessionReady, setSessionReady] = useState(!isNative);
  const importBusy = useRef(false);
  const importCancelRequested = useRef(false);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{completed: number; total: number}>();
  const [importStopping, setImportStopping] = useState(false);
  const lastImportDirectory = useRef<string | undefined>(undefined);
  const lastFailedExports = useRef<ExportJob[]>([]);
  const exportCancelRequested = useRef(false);
  const exportRunId=useRef("");
  const exportBatchProgress = useRef<{total:number;offset:number;succeeded:number;failed:number;skipped:number;name:string} | null>(null);
  const exportBusy = useRef(false);
  const restoredSession = useRef<SessionSnapshot>({ paths: [] });
  const sessionWriteBlocked = useRef(false);
  const pendingSessionSave = useRef<(() => void) | null>(null);
  const sessionSaveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const sessionDigestTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const digestTarget = useRef<{ revision: symbol; info?: ProjectInfo } | null>(null);
  const sessionSaveEpoch = useRef(0);
  const [missingPhotos, setMissingPhotos] = useState<Array<{ path: string; reason: string }>>([]);
  const [pendingRelink, setPendingRelink] = useState<{ oldPath: string; photo: PhotoAsset } | null>(null);
  const [relinkError, setRelinkError] = useState<{ path: string; message: string } | null>(null);
  const [storageErrors, setStorageErrors] = useState<Record<string, string>>({});
  const [pendingStorageRecovery, setPendingStorageRecovery] = useState<StorageRecovery | null>(null);
  const templateUpdates=useTemplateUpdates(applyOfficialCatalog,!templateWriteBlocked.current,initialLibrary.catalog);

  function applyOfficialCatalog(catalog:BuiltInTemplateCatalog) {
    if(templateWriteBlocked.current)throw new Error("本机模板库尚未恢复，已保留原记录");
    const result=rebaseTemplateLibrary(templates,officialCatalog,catalog,overrideBases);
    const references=appendTemplateReferenceMigration(templateReferences.current,result.idMap);
    const nextDefault=result.idMap[preferredTemplateId]??preferredTemplateId;
    const persistedDefault = result.templates.some((item) => item.id === nextDefault) ? nextDefault : undefined;
    // Persist the baseline and edits as one snapshot before changing the UI.
    localStorage.setItem(templatesKey,serializeUserTemplates(result.templates,catalog,result.overrideBases,persistedDefault,references));
    templateReferences.current=references;
    defaultTemplateRef.current=nextDefault;templatesRef.current=mergeTemplatesWithSources(result.templates, templateSources.syncedTemplates);
    setTemplates(result.templates);setOfficialCatalog(catalog);setOverrideBases(result.overrideBases);
    if(nextDefault!==preferredTemplateId)setDefaultTemplateId(nextDefault);
    if(Object.keys(result.idMap).length) {
      restoredSession.current=migrateSessionTemplateReferences(restoredSession.current,references);
      setTemplateByPhoto(current=>Object.fromEntries(Object.entries(current).map(([id,template])=>[id,result.idMap[template]??template])));
      history.updateEntries(entry => { for(const [id,template] of Object.entries(entry.templates)) if(template && result.idMap[template])entry.templates[id]=result.idMap[template]; });
      setTemplatePrefs(current => remapTemplatePreferences(current, result.idMap));
    }
  }

  function toggleFrameSection(id:string, open:boolean) {
    const collapsed=ui.collapsedFrameSections??[];
    if(open===!collapsed.includes(id))return;
    try { interfaceSettings.save({...ui,collapsedFrameSections:open?collapsed.filter(value=>value!==id):[...collapsed,id]}); }
    catch(error) { setMessage(`界面分组状态暂未保存：${String(error)}`); }
  }

  function storageError(scope: string, message: string) {
    setStorageErrors(current => current[scope] === message ? current : { ...current, [scope]: message });
  }

  useEffect(() => () => releaseBrowserPhotos(), []);

  const photoIndex = useMemo(() => new Map(photos.map(photo => [photo.id, photo])), [photos]);
  const activePhoto = photoIndex.get(activeId) ?? photos[0];
  const menuPhoto = photoMenu && photoIndex.get(photoMenu.id);
  const clipboard = copiedLayout && photoIndex.has(copiedLayout.sourceId) ? copiedLayout : undefined;
  const pastePhoto = pendingPaste && photoIndex.get(pendingPaste);
  useEffect(() => {
    if (copiedLayout && !clipboard) setCopiedLayout(undefined);
    if (photoMenu && !menuPhoto) setPhotoMenu(undefined);
    if (pendingPaste && (!pastePhoto || !clipboard)) setPendingPaste(undefined);
  }, [copiedLayout, clipboard, photoMenu, menuPhoto, pendingPaste, pastePhoto]);
  useEffect(() => {
    if (collageDraft.current?.members.some(id => !photoIndex.has(id))) collageDraft.current = undefined;
  }, [photoIndex]);
  const overview = browse && !!activePhoto;
  const activeDocument = activeId ? documents[activeId] : undefined;
  const activeTemplate = templateByPhoto[activeId] ?? defaultTemplateId;
  const activeDesign = editableDocuments[activeId];
  currentDocument.current = activeDesign;
  const selectedLayers = activeDocument?.layers.filter(item => selectedLayerIds.includes(item.id)) ?? [];
  useEffect(() => {
    if (editingGroupId && (!activeDocument?.layers.some(layer => layer.groupId === editingGroupId) ||
        selectedLayerIds.some(id => activeDocument?.layers.find(layer => layer.id === id)?.groupId !== editingGroupId))) setEditingGroupId(undefined);
  }, [activeDocument, selectedLayerIds, editingGroupId]);
  const selectedCount = checkedIds.length;
  const exportBlockedReason = !sessionReady || loadState === "loading" ? "等待照片读取完成"
    : sessionWriteBlocked.current && restoredSession.current.paths.length > 0 ? "工作记录未完整恢复，请先备份并恢复工作记录" : "";
  const checkedSet = useMemo(() => new Set(checkedIds), [checkedIds]);
  const visiblePhotos = useMemo(() => filterPhotos(photos, photoFilter), [photos, photoFilter]);
  const visiblePhotoIds = useMemo(() => new Set(visiblePhotos.map(photo => photo.id)), [visiblePhotos]);
  const visiblePhotoKeys = useMemo(() => new Set(visiblePhotos.map(photo => photo.path || photo.id)), [visiblePhotos]);
  const filtersActive = photoFilterActive(photoFilter);
  const customOrder = filtersActive || !!photoFilter.descending || (photoFilter.sort ?? "import") !== "import";
  const scopes = useMemo(() => reviewSets(photos, checkedSet, customOrder ? visiblePhotos : undefined),
    [photos, checkedSet, visiblePhotos, customOrder]);
  const scopeLabel = filtersActive ? "筛选结果" : "列表顺序";
  // Reviewing a subset is temporary. Only the range picker in the export dialog
  // can change a project's remembered range. Filtered order is always transient.
  const deliveryCurrentId = reviewPhotoId ?? activeId;
  const useListOrder = reviewExport === "filtered" && !!scopes.filtered;
  const deliveryRange = reviewExport === "filtered"
    ? (useListOrder ? "all" : exportSettings.range)
    : (reviewExport ?? exportSettings.range);
  const deliveryPhotos = useMemo(() => {
    const scope = useListOrder ? scopes.filtered! : photos;
    if (!excludedPaths.length) return scope;
    const excluded = new Set(excludedPaths);
    return scope.filter(photo => !excluded.has(photo.path));
  }, [useListOrder, scopes.filtered, excludedPaths, photos]);
  const deliverySettings = useMemo(() => deliveryRange === exportSettings.range
    ? exportSettings : { ...exportSettings, range: deliveryRange }, [deliveryRange, exportSettings]);
  const { toggleChecked, extendChecked, selectVisible } = usePhotoSelection(visiblePhotos, activeId, checkedIds, setCheckedIds);
  const hiddenSelectedCount = scopes.hiddenSelected;
  const visibleSelectedCount = selectedCount - hiddenSelectedCount;
  const affectedCollages = useMemo(() => {
    if (!pendingRemoval || !collageLibrary.entries.length) return 0;
    const removed = new Set([...pendingRemoval.missingPaths, ...pendingRemoval.ids.map(id=>photoIndex.get(id)?.path)]);
    return collageLibrary.entries.filter(sheet => sheet.members.some(member => member.photo && removed.has(member.photo))).length;
  }, [pendingRemoval, photoIndex, collageLibrary]);
  const pendingHiddenCount = pendingRemoval?.ids.filter(id => !visiblePhotoIds.has(id)).length ?? 0;
  const canUndo = history.canUndo;
  const canRedo = history.canRedo;

  useEffect(() => {
    if (templateWriteBlocked.current) { storageError("templates", initialLibrary.issue); return; }
    const persistedDefault = templates.some(item => item.id === preferredTemplateId) ? preferredTemplateId : undefined;
    try { localStorage.setItem(templatesKey, serializeUserTemplates(templates,officialCatalog,overrideBases,persistedDefault,templateReferences.current)); storageError("templates", ""); }
    catch (error) { storageError("templates", `模板库暂未保存，请先导出备份：${String(error)}`); }
  }, [templates,officialCatalog,overrideBases,preferredTemplateId]);

  useEffect(() => {
    if (!templateSources.ready) return;
    try { localStorage.setItem(defaultTemplateKey, preferredTemplateId); storageError("defaultTemplate", ""); }
    catch { storageError("defaultTemplate", "默认模板未能保存，下次启动可能恢复旧设置。"); }
  }, [preferredTemplateId, templateSources.ready]);

  useEffect(() => {
    if (!isNative) return;
    let dispose: (() => void) | undefined;
    let cancelled = false;
    void listen<ExportProgress>("export-progress", (event) => {
      if (!cancelled && exportBusy.current) {
        const batch = exportBatchProgress.current, progress = event.payload;
        if(progress.runId&&progress.runId!==exportRunId.current)return;
        setExportProgress(batch ? {...progress,total:batch.total,current:batch.offset+progress.current,completed:batch.offset+progress.completed,
          succeeded:batch.succeeded+progress.succeeded,failed:batch.failed+progress.failed,skipped:batch.skipped+progress.skipped,fileName:batch.name?`${batch.name} · ${progress.fileName}`:progress.fileName} : progress);
      }
    }).then((unlisten) => {
      if (cancelled) unlisten(); else dispose = unlisten;
    }).catch((error) => { if (!cancelled) setMessage(`导出进度监听失败：${String(error)}`); });
    return () => { cancelled = true; dispose?.(); };
  }, []);

  useEffect(() => {
    setExportIssues((current) => current.some((issue) => issue.field === "preflight") ? [] : current);
  }, [exportSettings]);

  useEffect(() => {
    if (!isNative) return;
    let cancelled = false;
    async function restoreSession() {
      // StrictMode can tear down the first effect before any IPC work starts.
      await Promise.resolve();
      if (cancelled) return;
      setLoadState("loading");
      try {
        const content = await sessionStore.read();
        if (cancelled) return;
        const session = parseSession(content);
        const migrated = session.projectInfo?.savedDigest
          ? await migrateNavigationDigest(session).catch(() => session) : session;
        if (cancelled) return;
        const saved = migrateSessionTemplateReferences(migrated,templateReferences.current);
        restoredSession.current = saved;
        setCollageLibrary(unpackLibrary(saved));
        setProjectInfo(saved.projectInfo);
        if (saved.exportSettings) setExportSettings({ ...defaultExport, ...saved.exportSettings, suffixMode: saved.exportSettings.suffixMode ?? "custom" });
        if (saved.paths?.length) {
          const paths = [...new Set(saved.paths)];
          const order = new Map(paths.map((path, index) => [path, index]));
          const checkedPaths = new Set(saved.checkedPaths ?? []);
          let restored = 0;
          let failed = 0;
          let pending:InspectReport[]=[],timer:ReturnType<typeof setTimeout>|undefined;
          const flush=()=>{
            timer=undefined;
            if(cancelled){pending=[];return;}
            const reports=pending;pending=[];
            const batch:PhotoAsset[]=[],batchDocuments:Record<string,EditorDocument>={},batchTemplates:Record<string,string>={};
            const failures=reports.flatMap(report=>report.failures);
            const currentSaved=migrateSessionTemplateReferences(saved,templateReferences.current);
            for (const item of reports.flatMap(report=>report.items)) {
              const photo = { ...item, fileName: saved.fileNamesByPath?.[item.path] ?? item.fileName, overrides: saved.overridesByPath?.[item.path], crop: saved.cropsByPath?.[item.path] };
              const sourceTemplate = currentSaved.templateIdsByPath?.[photo.path] ?? currentSaved.activeTemplate ?? defaultTemplateRef.current;
              const template=templatesRef.current.find(template=>template.id===sourceTemplate)??templatesRef.current[0];
              batchDocuments[photo.id]=saved.documentsByPath?.[photo.path] ?? documentFromTemplate(template,photo);
              batchTemplates[photo.id]=saved.documentsByPath?.[photo.path] ? sourceTemplate : template.id;
              batch.push(photo);
            }
            if(batch.length){
              setDocuments(current=>({...current,...batchDocuments}));setTemplateByPhoto(current=>({...current,...batchTemplates}));
              setPhotos(current=>[...current,...batch].sort((a,b)=>(order.get(a.path)??0)-(order.get(b.path)??0)));
              if(!restored)setActiveId(batch[0].id);
              setCheckedIds(current=>[...current,...batch.filter(photo=>checkedPaths.has(photo.path)).map(photo=>photo.id)]);
              restored+=batch.length;
            }
            if(failures.length)setMissingPhotos(current=>[...current,...failures]);failed+=failures.length;
          };
          try{
            await inspectPhotoPaths(paths,path=>invoke<InspectReport>("inspect_images_resilient",{paths:[path]}),{
              activePath:saved.activePath,cancelled:()=>cancelled,
              onResult:report=>{pending.push(report);if(!restored && report.items.length){clearTimeout(timer);flush();}else if(timer===undefined)timer=setTimeout(flush,50);},
              onProgress:(completed,total)=>setMessage(`正在恢复 ${completed}/${total} 张照片`),
            });
          }finally{clearTimeout(timer);}
          if(cancelled)return;
          flush();
          setMessage(failed
            ? `已恢复 ${restored} 张照片，${failed} 张原图已移动或不可读取，请重新导入`
            : restored ? `已恢复上次的 ${restored} 张照片` : "");
        }
        setLoadState("idle");
      } catch (error) {
        if (!cancelled) {
          sessionWriteBlocked.current = true;
          storageError("session", "上次工作无法完整恢复，原始记录已保留；本次修改暂不自动保存。");
          setLoadState("error");
          setMessage(`无法恢复上次工作：${String(error)}`);
        }
      } finally {
        if (!cancelled) setSessionReady(true);
      }
    }
    void restoreSession();
    return () => { cancelled = true; };
  }, []);

  function captureSession(): SessionSnapshot {
    return captureWorkspaceSnapshot({photos,checkedIds,documents:editableDocuments,activeId,activePath:activePhoto?.path ?? "",
      activeDocument:currentDocument.current,saved:restoredSession.current,missingPhotos,templateByPhoto,collageLibrary:librarySnapshot.current,
      exportSettings,referenceEpoch:templateReferenceEpoch(templateReferences.current),projectInfo});
  }

  function flushSessionSave() {
    clearTimeout(sessionSaveTimer.current);
    const persist = pendingSessionSave.current;
    pendingSessionSave.current = null;
    persist?.();
  }

  // Photo and draft navigation is recoverable, but excluded from projectDigest.
  // A navigation write must neither restart nor invalidate an edit's pending check.
  const projectRevision = useMemo(() => Symbol(), [
    checkedIds, documents, exportSettings, photos, templateByPhoto, missingPhotos, collageLibrary.entries,
  ]);
  const latestProjectRevision = useRef(projectRevision);
  useLayoutEffect(() => { latestProjectRevision.current = projectRevision; }, [projectRevision]);

  // Install the save for this exact commit before another input can relocate
  // paths or switch projects. Expensive batches are coalesced outside paint.
  useLayoutEffect(() => {
    if (!isNative || !sessionReady || loadState === "loading" || sessionWriteBlocked.current) return;
    const navigationOnly = digestTarget.current?.revision === projectRevision && digestTarget.current.info === projectInfo;
    pendingSessionSave.current = () => {
      const cached = navigationOnly && lastRecovery.current?.snapshot === restoredSession.current
        ? lastRecovery.current : null;
      lastRecovery.current = null;
      const snapshot = cached
        ? { ...cached.snapshot, activePath: activePhoto?.path ?? "", activeCollage: librarySnapshot.current.current }
        : captureSession();
      const epoch = ++sessionSaveEpoch.current;
      if (!navigationOnly) {
        const target = { revision: projectRevision, info: projectInfo };
        digestTarget.current = target;
        clearTimeout(sessionDigestTimer.current);
        if (projectInfo?.savedDigest) sessionDigestTimer.current = setTimeout(() => {
          if (digestTarget.current !== target) return;
          void workspaceDigest(snapshot).then(digest => {
            if (digestTarget.current === target) setProjectDirty(digest !== projectInfo.savedDigest);
          }).catch(() => { if (digestTarget.current === target) setProjectDirty(true); });
        }, 300);
        else setProjectDirty(snapshot.paths.length > 0 || !!snapshot.collages?.length);
      }
      function settled(error?: string) {
        if (sessionSaveEpoch.current !== epoch) return;
        setSnapshotSaving(false);
        sessionPersistError.current = error ?? "";
        storageError("session", error ?? "");
      }
      try {
        const encode = cached?.encode ?? (photos.length >= 250 ? encodeWorkspaceBody(snapshot) : undefined);
        const positioned = cached && sessionStore.savePosition({
          activePath: snapshot.activePath ?? "", activeCollage: snapshot.activeCollage,
        });
        const pending = positioned ? undefined : sessionStore.save(encode ? encode(snapshot) : JSON.stringify(snapshot));
        const remember = () => {
          if (encode && sessionSaveEpoch.current === epoch) lastRecovery.current = { snapshot, encode };
          settled();
        };
        // The live workspace is the basis for all subsequent edits. Only the
        // status indicator may claim durable success after the writer settles.
        restoredSession.current = snapshot;
        if (pending) {
          setSnapshotSaving(true);
          void pending.then(remember, error => settled(sessionWriteError(error)));
        } else remember();
      } catch (error) { settled(sessionWriteError(error)); }
    };
    // Slider frames only update the active document. Serialize once at gesture
    // completion (or after input has been idle), rather than once per frame.
    // A draft switch changes the active ID only. Coalesce that navigation
    // for large shoots, while actual composition edits still save at once.
    const changedDrafts = scheduledLibrary.current.entries !== collageLibrary.entries;
    scheduledLibrary.current = collageLibrary;
    if (!changedDrafts && (transactionStart.current || photos.length >= 250)) {
      clearTimeout(sessionSaveTimer.current);
      // Large navigation-only snapshots can wait until the camera settles.
      sessionSaveTimer.current = setTimeout(flushSessionSave, transactionStart.current ? 400 : navigationOnly ? 250 : 120);
    } else flushSessionSave();
    return () => clearTimeout(sessionSaveTimer.current);
  }, [activePhoto?.path, projectRevision, projectInfo, collageLibrary.current, sessionReady, loadState]);

  useEffect(() => () => {
    flushSessionSave();
    clearTimeout(sessionDigestTimer.current);
    digestTarget.current = null;
    sessionSaveEpoch.current++;
  }, []);

  function retryDefaultTemplateSave() {
    try { localStorage.setItem(defaultTemplateKey, preferredTemplateId); storageError("defaultTemplate", ""); }
    catch { storageError("defaultTemplate", "默认模板仍未能保存，请检查可用存储空间后重试。"); }
  }

  function beginStorageRecovery(scope: "session" | "templates") {
    if (!sessionReady || loadState === "loading") return;
    try {
      const key = scope === "session" ? sessionKey : templatesKey;
      const keys = scope === "session" ? [key] : [key, "yingkuang-templates-v2", "yingkuang-templates-v1"];
      const persistedDefault = templates.some(item => item.id === preferredTemplateId) ? preferredTemplateId : undefined;
      const currentContent = scope === "session" ? JSON.stringify(captureSession()) : serializeUserTemplates(templates,officialCatalog,overrideBases,persistedDefault,templateReferences.current);
      if (scope === "session") parseSession(currentContent);
      setPendingStorageRecovery({ scope, key, label: scope === "session" ? "工作记录" : "模板库",
        backupSnapshots: scope === "session" ? sessionStore.backupSnapshots : undefined,
        description: scope === "session" ? `当前批次有 ${photos.length} 张可用照片和 ${missingPhotos.length} 条缺失记录。` : `当前可读取 ${templates.length} 个模板。`,
        originalRecords: Object.fromEntries(keys.map(key => [key, localStorage.getItem(key)])), currentContent });
    } catch (error) { storageError(scope, `无法准备恢复备份，原记录仍保留：${String(error)}`); }
  }

  function storageRecovered(recovery: StorageRecovery) {
    if (recovery.scope === "session") {
      sessionWriteBlocked.current = false;
      sessionPersistError.current = "";
      restoredSession.current = parseSession(recovery.currentContent);
    } else templateWriteBlocked.current = false;
    storageError(recovery.scope, "");
    setPendingStorageRecovery(null);
    setMessage(`${recovery.label}已恢复自动保存，原始记录已备份到所选文件`);
  }

  async function selectReplacementPhoto(oldPath: string) {
    if (importBusy.current || loadState === "loading") return;
    importBusy.current = true;
    setRelinkError(null);
    setLoadState("loading");
    try {
      const path = await open({ multiple: false, directory: false, title: "重新定位原图", filters: [{ name: "摄影图片", extensions: imageExtensions }] });
      if (typeof path !== "string") return;
      if (photos.some(photo => photo.path === path) || missingPhotos.some(photo => photo.path === path && path !== oldPath)) throw new Error("所选照片已在当前批次中，请选择对应的原图");
      const report = await invoke<InspectReport>("inspect_images_resilient", { paths: [path] });
      const photo = report.items[0];
      if (!photo) throw new Error(report.failures[0]?.reason ?? "无法读取所选照片");
      setPendingRelink({ oldPath, photo });
    } catch (error) {
      setRelinkError({ path: oldPath, message: `重新定位失败：${String(error)}` });
    } finally {
      importBusy.current = false;
      setLoadState("idle");
    }
  }

  function restoreRelocatedPhotos(pairs:{oldPath:string;photo:PhotoAsset}[]) {
    if(!pairs.length)return;
    const ids=new Set(photos.map(photo=>photo.id));
    for(const pair of pairs){if(ids.has(pair.photo.id))throw new Error("所选照片已在当前批次中");ids.add(pair.photo.id);}
    const saved=relocateSessionPaths(captureSession(),pairs.map(pair=>({oldPath:pair.oldPath,newPath:pair.photo.path})));
    const additions=pairs.map(({photo})=>({...photo,fileName:saved.fileNamesByPath?.[photo.path]??photo.fileName,overrides:saved.overridesByPath?.[photo.path],crop:saved.cropsByPath?.[photo.path]}));
    const nextDocuments={...editableDocuments},nextTemplates={...templateByPhoto};
    for(const photo of additions){
      const templateId=saved.templateIdsByPath?.[photo.path]??defaultTemplateId;
      const template=allTemplates.find(template=>template.id===templateId)??allTemplates[0];
      nextDocuments[photo.id]=cloneDocument(saved.documentsByPath?.[photo.path]??(template?documentFromTemplate(template,photo):createDefaultDocument()));
      nextTemplates[photo.id]=templateId;
    }
    commitTransaction();restoredSession.current=saved;
    setCollageLibrary(unpackLibrary(saved));
    collageDraft.current = undefined;
    setDocuments(nextDocuments);setTemplateByPhoto(nextTemplates);
    const order=new Map(saved.paths.map((path,index)=>[path,index]));
    setPhotos(current=>[...current,...additions].sort((a,b)=>(order.get(a.path)??Infinity)-(order.get(b.path)??Infinity)));
    setCheckedIds(current=>[...new Set([...current,...additions.filter(photo=>saved.checkedPaths?.includes(photo.path)).map(photo=>photo.id)])]);
    setMissingPhotos(current=>current.filter(item=>!pairs.some(pair=>pair.oldPath===item.path)));
    setActiveId(additions[0].id);setPhotoFilter(emptyPhotoFilter);setSelectedLayerIds([]);
    setMessage(`已重新定位 ${pairs.length} 张照片，原排版、裁切和文字已恢复，请检查画面`);
  }
  function confirmReplacementPhoto() {
    if(!pendingRelink)return;
    try{restoreRelocatedPhotos([{oldPath:pendingRelink.oldPath,photo:pendingRelink.photo}]);}
    catch(error){setRelinkError({path:pendingRelink.oldPath,message:`重新定位失败：${String(error)}`});}
    setPendingRelink(null);
  }
  async function locateProjectDirectory(){
    if(importBusy.current||exportBusy.current)return;
    importBusy.current=true;setProjectBusy(true);setProjectReading(true);setProjectError("");setProjectStatus("");setDirectoryRelink(undefined);projectCancelRequested.current=false;
    try{
      const directory=await open({directory:true,multiple:false,title:"选择移动后的原图目录"});if(typeof directory!=="string")return;
      setProjectStatus("正在匹配目录中的原图…");
      const paths=await invoke<string[]>("list_image_files",{directory});
      const match=matchRelocationPaths(missingPhotos.map(photo=>photo.path),paths,photos.map(photo=>photo.path));
      const report=await inspectPhotoPaths(match.matches.map(pair=>pair.newPath),path=>invoke<InspectReport>("inspect_images_resilient",{paths:[path]}),{cancelled:()=>projectCancelRequested.current,onProgress:(done,total)=>setProjectStatus(`正在核对原图 ${done}/${total}…`)});
      if(!report||projectCancelRequested.current)return;
      const pairs=validateRelocationDimensions(captureSession(),match.matches.flatMap(pair=>{const photo=report.items.find(photo=>photo.path===pair.newPath);return photo?[{oldPath:pair.oldPath,photo}]:[];}));
      setDirectoryRelink({pairs,unresolved:missingPhotos.length-pairs.length});setProjectStatus("");
    }catch(error){setProjectError(String(error));}finally{importBusy.current=false;setProjectBusy(false);setProjectReading(false);if(projectCancelRequested.current)setProjectStatus("已停止匹配，当前工作保持不变");}
  }
  async function savePortableProject(name:string){
    if(importBusy.current||exportBusy.current)return;
    importBusy.current=true;setProjectBusy(true);setProjectError("");setProjectStatus("");
    try{
      commitTransaction();
      const directory=await open({directory:true,multiple:false,title:"选择便携项目的保存目录"});if(typeof directory!=="string")return;
      const { content } = encodePhotoProject(captureSession(), name, projectInfo?.id);
      setProjectStatus("正在复制原图，请保持窗口开启…");
      const path=await invoke<string>("write_portable_project",{directory, content});
      setProjectStatus(`便携项目已保存：${path}`);
    }catch(error){setProjectError(`便携项目保存失败：${String(error)}`);setProjectStatus("");}
    finally{importBusy.current=false;setProjectBusy(false);}
  }

  function clearHistory() {
    history.clear();
    transactionStart.current = null;
    setHistoryRevision((value) => value + 1);
  }

  function captureHistory(ids: string[]): HistoryEntry {
    const entry: HistoryEntry = { documents: {}, overrides: {}, templates: {}, crops: {} };
    for (const id of new Set(ids)) {
      const photo = photoIndex.get(id);
      const document = id === activeId ? currentDocument.current : editableDocuments[id];
      if (!photo || !document) continue;
      entry.documents[id] = cloneDocument(document);
      entry.overrides[id] = structuredClone(photo.overrides);
      entry.templates[id] = templateByPhoto[id];
      entry.crops[id] = structuredClone(photo.crop);
    }
    return entry;
  }

  function pushHistory(entry: HistoryEntry, label: string) {
    if (!Object.keys(entry.documents).length) return;
    history.record({ ...entry, label });
    setHistoryRevision(value => value + 1);
  }

  function restoreHistory(entry: HistoryEntry) {
    if (entry.documents[activeId]) {
      preparePhotoEdit(appShell.current);
      currentDocument.current = cloneDocument(entry.documents[activeId]);
    }
    setDocuments(current => ({ ...current, ...structuredClone(entry.documents) }));
    setPhotos(current => current.map(photo => Object.prototype.hasOwnProperty.call(entry.overrides, photo.id)
      ? { ...photo, overrides: structuredClone(entry.overrides[photo.id]), crop: structuredClone(entry.crops[photo.id]) } : photo));
    setTemplateByPhoto(current => {
      const next = { ...current };
      for (const [id, template] of Object.entries(entry.templates)) {
        if (template === undefined) delete next[id]; else next[id] = template;
      }
      return next;
    });
    setSelectedLayerIds(current => current.filter(id => currentDocument.current?.layers.some(layer => layer.id === id)));
    setHistoryRevision(value => value + 1);
  }

  function replaceActiveDocument(next: EditorDocument, record = true) {
    if (!activeId || !activeDocument) return;
    if (record) {
      if (!transactionStart.current) preparePhotoEdit(appShell.current);
      pushHistory(captureHistory([activeId]), describeEdit(currentDocument.current ?? activeDocument, next));
    }
    // A pointerup can follow pointermove before React paints the final position.
    currentDocument.current = next;
    setDocuments(current => ({ ...current, [activeId]: next }));
    setHistoryRevision(value => value + 1);
  }

  function updateDocument(mutator: (draft: EditorDocument) => void, record = true) {
    if (!currentDocument.current) return;
    const next = cloneDocument(currentDocument.current);
    mutator(next);
    replaceActiveDocument(next, record);
  }

  function beginTransaction() {
    if (!transactionStart.current && currentDocument.current) transactionStart.current = captureHistory([activeId]);
  }

  function commitTransaction() {
    const before = transactionStart.current;
    if (!before) return;
    const ids = Object.keys(before.documents);
    const after = captureHistory(ids);
    if (!sameLayoutValue(before, after) && after.documents[ids[0]]) {
      pushHistory(before, describeEdit(before.documents[ids[0]], after.documents[ids[0]]));
    }
    transactionStart.current = null;
    flushSessionSave();
  }

  function historyMessage(entry: HistoryEntry, action: string) {
    const ids = Object.keys(entry.documents);
    if (ids.length > 1) return `已${action} · ${ids.length} 张照片`;
    return `已${action} · ${photoIndex.get(ids[0])?.fileName ?? "上一步"}`;
  }

  function goToHistory(position: number, label: string) {
    if (position === history.position) return;
    const entry = moveWorkspaceHistory(history, position, captureHistory);
    restoreHistory(entry);
    setCaptionDraft(null);
    setMessage(historyMessage(entry, label));
  }

  function openHistory() {
    if (editorRef.current?.isInteracting()) return;
    commitTransaction();
    setShowHistory(true);
  }

  function undo() {
    if (history.canUndo) goToHistory(history.position - 1, "撤销");
  }

  function applyCrop(crop: PhotoCrop | undefined) {
    if (!activePhoto) return;
    commitTransaction();
    if (JSON.stringify(activePhoto.crop) !== JSON.stringify(crop)) {
      pushHistory(captureHistory([activeId]), crop ? "裁切与旋转" : "恢复完整照片");
      const nextPhoto = { ...activePhoto, crop };
      if (activeDocument) {
        const nextDocument = reorientBrowserTemplateDocument(allTemplates.find(template => template.id === activeTemplate), activePhoto, nextPhoto, activeDesign);
        currentDocument.current = nextDocument;
        setDocuments(current => ({ ...current, [activeId]: nextDocument }));
        setSelectedLayerIds(current => current.filter(id => nextDocument.layers.some(layer => layer.id === id)));
      }
      setPhotos(current => current.map(photo => photo.id === activeId ? { ...photo, crop } : photo));
    }
    setShowCrop(false);
    setMessage(crop ? "已应用裁切与旋转，相框与水印已适配选区" : "已恢复完整照片");
  }

  function redo() {
    if (history.canRedo) goToHistory(history.position + 1, "重做");
  }

  function updateLayers(patches: LayerPatch[], record = true) {
    if (!currentDocument.current) return;
    const togglesOnly = patches.every(({ patch }) => Object.keys(patch).every(key => key === "locked" || key === "visible"));
    if (!togglesOnly && selectionLocked(currentDocument.current, patches.map(item => item.id))) return;
    const changed = patches.filter(({ id, patch }) => {
      const layer = currentDocument.current!.layers.find(item => item.id === id);
      return layer && Object.entries(patch).some(([key, value]) => {
        const visual = activeDocument?.layers.find(item => item.id === id);
        const previous = (key === "x" || key === "y") && visual ? visual[key] : layer[key as keyof WatermarkLayer];
        return typeof previous === "number" && typeof value === "number" ? Math.abs(previous - value) > 1e-9 : previous !== value;
      });
    });
    if (!changed.length) return;
    updateDocument(draft => {
      releaseLayoutRules(draft, changed, activePhoto ? calculateGeometry(activePhoto, draft) : undefined,
        activeDocument, activePhoto ? doc => resolveBrowserLayout(doc, activePhoto) : undefined);
      for (const { id, patch } of changed) {
        const layer = draft.layers.find(item => item.id === id);
        if (layer) Object.assign(layer, patch);
      }
    }, record);
  }

  function arrangeLayers(patches: LayerPatch[], action: ArrangeAction, reference: AlignReference) {
    if (!activePhoto || !currentDocument.current || selectionLocked(currentDocument.current, selectedLayerIds)) return;
    updateDocument(draft => {
      commitArrangement(draft, patches, action, reference, calculateGeometry(activePhoto, draft), activeDocument,
        doc => resolveBrowserLayout(doc,activePhoto));
    });
  }

  function changeDistributionRange(axis: "x" | "y", ratio: number, record = true) {
    if (!activePhoto || !currentDocument.current || selectionLocked(currentDocument.current, selectedLayerIds)) return;
    const next = cloneDocument(currentDocument.current);
    if (setBrowserDistributionRange(next, activePhoto, selectedLayerIds, axis, {reference:"canvas",ratio})) replaceActiveDocument(next, record);
  }

  function clearDistributionRange() {
    if (!activePhoto || !currentDocument.current || selectionLocked(currentDocument.current, selectedLayerIds)) return;
    updateDocument(draft => {
      for (const axis of ["x", "y"] as const) setBrowserDistributionRange(draft, activePhoto, selectedLayerIds, axis, null);
    });
  }

  function addPhotos(next: PhotoAsset[], activate = true) {
    if (!next.length) return;
    const recovered = new Set(missingPhotos.map(item => item.path));
    const saved = restoredSession.current;
    next = next.map(photo => recovered.has(photo.path) ? {
      ...photo,
      fileName: saved.fileNamesByPath?.[photo.path] ?? photo.fileName,
      overrides: saved.overridesByPath?.[photo.path],
      crop: saved.cropsByPath?.[photo.path],
    } : photo);
    setMissingPhotos(current => current.filter(item => !next.some(photo => photo.path === item.path)));
    const selectedTemplate = allTemplates.find((template) => template.id === defaultTemplateId) ?? allTemplates[0];
    setPhotos((current) => {
      const known = new Set(current.map((photo) => photo.path || photo.id));
      const combined = [...current, ...next.filter(photo => !known.has(photo.path || photo.id))];
      if (next.some(photo => recovered.has(photo.path))) {
        const order = new Map(saved.paths.map((path, index) => [path, index]));
        combined.sort((a, b) => (order.get(a.path) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.path) ?? Number.MAX_SAFE_INTEGER));
      }
      return combined;
    });
    setDocuments((current) => {
      const result = { ...current };
      for (const photo of next) if (!result[photo.id]) result[photo.id] = recovered.has(photo.path) && saved.documentsByPath?.[photo.path]
        ? cloneDocument(saved.documentsByPath[photo.path])
        : selectedTemplate ? documentFromTemplate(selectedTemplate, photo) : createDefaultDocument();
      return result;
    });
    if (selectedTemplate) setTemplateByPhoto((current) => {
      const result = { ...current };
      for (const photo of next) if (!result[photo.id]) result[photo.id] = (recovered.has(photo.path) ? saved.templateIdsByPath?.[photo.path] : undefined) ?? selectedTemplate.id;
      return result;
    });
    const toCheck = next.filter(photo => !recovered.has(photo.path) || saved.checkedPaths?.includes(photo.path));
    setCheckedIds((current) => [...new Set([...current, ...toCheck.map(photo => photo.id)])]);
    if (activate) {
      setPhotoFilter(emptyPhotoFilter);
      setActiveId(next[0].id);
      setSelectedLayerIds([]);
    }
  }

  async function openExample() {
    if (importBusy.current || !sessionReady || photos.length) return;
    importBusy.current = true;
    setLoadState("loading");
    try {
      const photo = isNative ? await invoke<PhotoAsset>("open_example_photo") : demoPhoto;
      // Keep illustrative values separate from the file's real EXIF.
      const overrides = { ...demoPhoto.metadata, capturedDate: "2026-08-22" };
      addPhotos([isNative ? { ...photo, overrides } : photo]);
      chooseTool("frame");
      setLoadState("idle");
      setMessage("已打开示例照片，拍摄参数仅作演示");
    } catch (error) {
      setLoadState("error");
      setMessage(`示例照片打开失败：${String(error)}`);
    } finally {
      importBusy.current = false;
    }
  }

  function reportImport(report: ImportSummary) {
    setImportSummary(report.failures.length || report.ignored || report.duplicates || report.stopped ? report : undefined);
  }

  function finishImport() {
    if (appShell.current?.querySelector(".import-progress")) prepareReframe(appShell.current);
    importBusy.current = false;
    setImporting(false);
    setImportProgress(undefined);
    setImportStopping(false);
  }

  async function importNativePhotos(source: "files" | "folder" | string[], retry = false) {
    if (importBusy.current || loadState === "loading") return;
    importBusy.current = true; importCancelRequested.current = false; setImportStopping(false);
    setMessage("");
    try {
      const dropped = Array.isArray(source);
      const defaultPath = lastImportDirectory.current ?? readImportDirectory();
      const selection = dropped ? source : source === "folder"
        ? await open({ directory: true, multiple: false, title: "选择照片文件夹", defaultPath })
        : await open({ multiple: true, directory: false, filters: [{ name: "摄影图片", extensions: imageExtensions }], defaultPath });
      const directory = selection && !dropped ? selectedImportDirectory(selection, source as "files" | "folder") : undefined;
      if (directory) {
        lastImportDirectory.current = directory;
        try { localStorage.setItem(importDirectoryKey, directory); storageError("importDirectory", ""); }
        catch { storageError("importDirectory", "最近导入目录暂未保存，本次仍会记住；重启后可能需要重新选择。"); }
      }
      if (!selection) return;
      if (!retry) setImportSummary(undefined);
      setImporting(true);
      setLoadState("loading");
      const resolved = dropped ? await invoke<{ paths: string[]; failures: InspectReport["failures"]; ignored: number }>("resolve_photo_paths", { paths: source }) : null;
      const selectedPaths = resolved ? resolved.paths : source === "folder" && typeof selection === "string"
        ? await invoke<string[]>("list_image_files", { directory: selection })
        : selection ? (Array.isArray(selection) ? selection : [selection]) : [];
      const report: ImportSummary = {
        imported: 0, failures: [...(resolved?.failures ?? [])], ignored: resolved?.ignored ?? 0, duplicates: 0, stopped: 0,
      };
      if (importCancelRequested.current) {
        reportImport({ ...report, stopped: selectedPaths.length });
        setLoadState("idle"); setMessage("已停止导入"); return;
      }
      if (!selectedPaths.length) {
        reportImport(report);
        setLoadState("idle");
        setMessage(resolved?.failures.length ? `无法读取拖入项目：${resolved.failures[0].reason}` : "未找到 JPEG 或 PNG 照片");
        return;
      }
      const known = new Set(photos.map(photo => photo.path));
      const paths = [...new Set(selectedPaths)].filter(path => !known.has(path));
      report.duplicates = selectedPaths.length - paths.length;
      if (!paths.length) {
        reportImport(report);
        setLoadState("idle");
        setMessage("所选照片已在当前批次中");
        return;
      }
      setLoadState("loading");
      let imported = 0;
      let completedCount = 0;
      const orderedPaths = [...new Set([...restoredSession.current.paths, ...photos.map(photo => photo.path), ...paths])];
      const sourceOrder = new Map(orderedPaths.map((path, index) => [path, index]));
      setImportProgress({ completed: 0, total: paths.length });
      await inspectPhotoBatches(
        paths, path => invoke<InspectReport>("inspect_images_resilient", { paths: [path] }),
        () => importCancelRequested.current,
        (result, completed) => {
          completedCount = completed;
          addPhotos(result.items, imported === 0 && (!retry || !activePhoto));
          imported += result.items.length;
          report.failures.push(...result.failures);
          setImportProgress({ completed, total: paths.length });
        },
      );
      setPhotos(current => [...current].sort((a,b) => (sourceOrder.get(a.path) ?? 0) - (sourceOrder.get(b.path) ?? 0)));
      setLoadState("idle");
      reportImport({ ...report, imported, stopped: paths.length - completedCount });
      const failed = report.failures.length;
      setMessage((importCancelRequested.current ? `已停止导入，已保留 ${imported} 张照片` : failed
        ? `已导入 ${imported} 张，${failed} 张无法读取`
        : `已导入 ${imported} 张照片`) + (resolved?.ignored ? `，已忽略 ${resolved.ignored} 个不支持的文件` : ""));
    } catch (error) {
      setLoadState("error");
      setMessage(String(error));
    } finally {
      finishImport();
    }
  }

  async function importBrowserPhotos(selectedFiles: File[]) {
    const files = selectedFiles.filter(file => /\.(jpe?g|png)$/iu.test(file.name));
    if (selectedFiles.length && !files.length) {
      reportImport({ imported: 0, failures: [], duplicates: 0, ignored: selectedFiles.length, stopped: 0 });
      setMessage("请添加 JPEG 或 PNG 照片"); return;
    }
    if (!files.length || importBusy.current) return;
    importBusy.current = true; importCancelRequested.current = false; setImportStopping(false); setImporting(true);
    setLoadState("loading");
    setMessage("");
    try {
      let imported = 0;
      const failures: InspectReport["failures"] = [];
      let duplicates = 0;
      setImportSummary(undefined);
      const known = new Set(photos.map(photo => photo.id));
      for (const [index, file] of files.entries()) {
        if (importCancelRequested.current) break;
        const id = `browser-${file.webkitRelativePath || file.name}-${file.size}-${file.lastModified}`;
        if (known.has(id)) { duplicates++; continue; }
        setImportProgress({ completed: index, total: files.length });
        try {
          // Library thumbnails stay small; retain the compressed file so the
          // active editor can decode original detail on demand.
          const bitmap = await createImageBitmap(file);
          try {
            if (importCancelRequested.current) break;
            const scale = Math.min(1, 720 / Math.max(bitmap.width, bitmap.height));
            const preview = document.createElement("canvas");
            preview.width = Math.max(1, Math.round(bitmap.width * scale));
            preview.height = Math.max(1, Math.round(bitmap.height * scale));
            const context = preview.getContext("2d");
            if (!context) throw new Error("无法生成缩略图");
            context.drawImage(bitmap, 0, 0, preview.width, preview.height);
            retainBrowserPhoto(id, file);
            addPhotos([{
              id,
              path: "",
              fileName: file.name,
              width: bitmap.width,
              height: bitmap.height,
              megapixels: (bitmap.width * bitmap.height) / 1_000_000,
              thumbnailDataUrl: preview.toDataURL(file.type === "image/png" ? "image/png" : "image/jpeg", 0.84),
              metadata: {},
            }], imported === 0);
            imported++;
            known.add(id);
          } finally {
            bitmap.close();
          }
        } catch (error) {
          failures.push({ path: file.webkitRelativePath || file.name, reason: `无法解码图片 · ${String(error)}` });
        }
      }
      const failed = failures.length;
      reportImport({ imported, failures, duplicates, ignored: selectedFiles.length - files.length, stopped: files.length - imported - failed - duplicates });
      setLoadState("idle");
      setMessage(`${importCancelRequested.current ? "已停止导入，已保留" : "已导入"} ${imported} 张照片${failed ? `，${failed} 张无法读取` : ""}，浏览器预览不读取 EXIF`);
    } catch (error) {
      setLoadState("error");
      setMessage(`读取图片失败：${String(error)}`);
    } finally {
      finishImport();
    }
  }

  function handleImport(source: "files" | "folder" = "files") {
    if (loadState === "loading") return;
    if (isNative) void importNativePhotos(source);
    else (source === "folder" ? folderInput : fileInput).current?.click();
  }

  const [fillTarget, setFillTarget] = useState<{ photoId: string; fields: MetadataKey[] }>();
  const fillPhoto = fillTarget && photoIndex.get(fillTarget.photoId);
  const workspaceCovered = !!(showHistory || fillPhoto || reviewPhoto || showImportReport || showPhotoIssues || pendingTemplate ||
    pendingPaste || showCommands || showContactSheet || showKeyboardHelp || showPreview || showCrop || showExport || exportResult ||
    showTemplateDialog || showTemplateManager || showPersonalProfile || showProjectDialog || showBatchSync ||
    interfaceSettings.open || closeDialog || pendingProjectSwitch || pendingRemoval || pendingRelink ||
    pendingStorageRecovery || projectBusy || exportRunning || exportChecking || closeSaving);
  // A close request or another dialog can take focus while a quick save is
  // writing. The close guard can display the error itself. Otherwise defer
  // the retry UI until the workspace is available again.
  useLayoutEffect(() => {
    if (!quickSaveFailed) return;
    if (closeDialog || showProjectDialog || !projectError) setQuickSaveFailed(false);
    else if (!workspaceCovered) {
      setQuickSaveFailed(false);
      setShowProjectDialog(true);
    }
  }, [quickSaveFailed, closeDialog, showProjectDialog, projectError, workspaceCovered]);
  // A fullscreen restore and the following React commit can finish in either
  // order. Target the newly mounted editor, after the dialog releases focus.
  const pendingCanvasFocus = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (!pendingCanvasFocus.current || workspaceCovered || photoMenu || overview) return;
    const id = pendingCanvasFocus.current;
    pendingCanvasFocus.current = undefined;
    if (id !== activeId) return;
    const canvas = appShell.current?.querySelector<HTMLElement>(".editor-panel .design-canvas");
    queueMicrotask(() => {
      if (canvas?.isConnected && !canvas.closest("[inert]")) canvas.focus({ preventScroll: true });
    });
  }, [activeId, workspaceCovered, photoMenu, overview]);

  const dropBlockedReason = !sessionReady || loadState === "loading" ? "正在读取照片，请稍后再拖入"
    : projectBusy ? "正在处理项目，请稍后再拖入"
    : exportRunning || exportChecking ? "正在导出，请完成后再拖入"
    : workspaceCovered ? "请先关闭弹窗，再拖入照片" : "";
  const photoDragging = usePhotoDrop({ native: isNative, paused: showTemplateManager, blockedReason: dropBlockedReason,
    onPaths: paths => { void importNativePhotos(paths); },
    onFiles: files => { void importBrowserPhotos(files); }, onMessage: setMessage });

  function activatePhoto(id: string) {
    commitTransaction();
    setActiveId(id);
    setCaptionDraft(null);
    currentDocument.current = editableDocuments[id];
    setSelectedLayerIds([]);
  }

  function removePhotos(ids: string[], missingPaths: string[]) {
    commitTransaction();
    const removed = new Set(ids);
    const remaining = photos.filter((photo) => !removed.has(photo.id));
    if (!remaining.length) { setBrowse(false); setShowInfo(false); setFocusMode(false); }
    const removedPaths = new Set([...missingPaths, ...photos.filter(photo => removed.has(photo.id)).map(photo => photo.path)]);
    const saved = structuredClone(restoredSession.current);
    setCollageLibrary(book => ({
      ...book, entries: book.entries.map(sheet => ({
        ...sheet, members: sheet.members.map(member => member.photo && removedPaths.has(member.photo)
          ? {...member,photo:null} : member),
      })),
    }));
    saved.paths = saved.paths.filter(path => !removedPaths.has(path));
    saved.checkedPaths = saved.checkedPaths?.filter(path => !removedPaths.has(path));
    if (saved.activePath && removedPaths.has(saved.activePath)) saved.activePath = "";
    for (const key of ["documentsByPath", "overridesByPath", "templateIdsByPath", "dimensionsByPath", "fileNamesByPath", "cropsByPath"] as const) {
      for (const path of removedPaths) if (saved[key]) delete saved[key][path];
    }
    restoredSession.current = saved;
    setMissingPhotos(current => current.filter(photo => !removedPaths.has(photo.path)));
    for (const id of removed) releaseBrowserPhoto(id);
    setPhotos(remaining);
    if (!remaining.length) setPhotoFilter(emptyPhotoFilter);
    setCheckedIds((current) => current.filter((id) => !removed.has(id)));
    setTemplateByPhoto((current) => {
      const next = { ...current };
      for (const id of removed) delete next[id];
      return next;
    });
    setDocuments((current) => {
      const next = { ...current };
      for (const id of removed) delete next[id];
      return next;
    });
    if (removed.has(activeId)) {
      const firstRemovedIndex = photos.findIndex((photo) => removed.has(photo.id));
      const nextPhoto = remaining.find((photo) => photos.indexOf(photo) > firstRemovedIndex) ?? remaining[remaining.length - 1];
      setActiveId(nextPhoto?.id ?? "");
      setSelectedLayerIds([]);
    }
    setReviewCursor(undefined);
    if (!remaining.length) { clearHistory(); setFocusMode(false); }
    else {
      history.retain(entry => retainHistoryPhotos(entry, removed));
      setHistoryRevision(value => value + 1);
    }
    setMessage(`已从当前批次移除 ${removed.size + missingPaths.length} 张照片，原图未删除`);
    setPendingRemoval(null);
  }

  function applyTemplate(template: TemplateRecord, targetIds: string[]) {
    commitTransaction();
    if (targetIds.length === 1 && targetIds[0] === activeId && template.id === activeTemplate &&
        activeBaseline && (sameLayoutValue(currentDocument.current, activeBaseline) ||
          sameLayoutValue(currentDocument.current, legacyBaseline))) {
      setMessage(`当前已使用“${template.name}”`);
      return;
    }
    pushHistory(captureHistory(targetIds), "套用 · " + template.name);
    if (activePhoto && targetIds.includes(activeId)) {
      preparePhotoEdit(appShell.current);
      currentDocument.current = documentFromTemplate(template, activePhoto);
      setSelectedLayerIds([]);
    }
    setDocuments((current) => {
      const next = { ...current };
      for (const id of targetIds) {
        const photo = photoIndex.get(id);
        if (!photo) continue;
        next[id] = documentFromTemplate(template, photo);
      }
      return next;
    });
    setTemplateByPhoto((current) => ({ ...current, ...Object.fromEntries(targetIds.map((id) => [id, template.id])) }));
    setTemplatePrefs(current => recordRecentTemplate(current, template.id));
    setMessage(`已应用“${template.name}”到 ${targetIds.length} 张照片`);
  }

  function applyTemplatePartial(template: TemplateRecord, mode: "frame" | "layers") {
    if (!activePhoto || !activeDocument) return;
    commitTransaction();
    const base = currentDocument.current ?? activeDocument;
    const nextDoc = applyTemplateMode(base, template, activePhoto, mode);
    if (sameLayoutValue(resolveBrowserLayout(base, activePhoto), resolveBrowserLayout(nextDoc, activePhoto))) {
      setMessage(`当前照片的${mode === "frame" ? "相框" : "水印"}已与“${template.name}”一致`);
      return;
    }
    pushHistory(captureHistory([activeId]), (mode === "frame" ? "套用相框 · " : "套用水印 · ") + template.name);
    preparePhotoEdit(appShell.current);
    setCaptionDraft(null);
    setEditingGroupId(undefined);
    currentDocument.current = nextDoc;
    setSelectedLayerIds([]);
    setDocuments((current) => ({ ...current, [activeId]: nextDoc }));
    setTemplatePrefs(current => recordRecentTemplate(current, template.id));
    setMessage(`已仅套用“${template.name}”的${mode === "frame" ? "相框与留白" : "水印与图形排版"} · 可撤销`);
  }

  function deriveTemplateOrientation(id: string, target: "landscape" | "portrait") {
    const sourceKey = target === "portrait" ? "landscape" : "portrait";
    const match = localTemplatesRef.current.find((item) => item.id === id);
    const sourceDoc = match?.layouts[sourceKey];
    if (!match || !sourceDoc) return;
    const derived = deriveOppositeOrientationLayout(sourceDoc, target);
    setTemplates((current) =>
      current.map((item) =>
        item.id === id
          ? {
              ...item,
              layouts: { ...item.layouts, [target]: derived },
              updatedAt: Date.now(),
            }
          : item,
      ),
    );
    setMessage(`已为“${match.name}”自动派生${target === "portrait" ? "竖图" : "横图"}布局`);
  }

  function copyLayout(id: string) {
    commitTransaction();
    const photo = photoIndex.get(id);
    const source = id === activeId ? currentDocument.current : editableDocuments[id];
    if (!source || !photo) return;
    setCopiedLayout({
      sourceId: id,
      fileName: photo.fileName,
      design: cloneDocument(source),
      templateId: templateByPhoto[id] ?? defaultTemplateId,
    });
    setMessage(`已复制 ${photo.fileName} 的排版`);
  }

  function pasteLayout(id: string, confirmed = false) {
    const target = photoIndex.get(id);
    if (!clipboard || !target || !documents[id]) return;
    commitTransaction();
    const resolved = resolveEditableBrowserLayout(clipboard.design, target);
    if (sameLayoutValue(resolved, editableDocuments[id]) && (templateByPhoto[id] ?? defaultTemplateId) === clipboard.templateId) {
      setMessage("这张照片的排版已相同");
      return;
    }
    if (!confirmed && documents[id].layers.some(layer => layer.locked)) {
      setPendingPaste(id);
      return;
    }
    pushHistory(captureHistory([id]), "粘贴排版");
    setDocuments(current => ({ ...current, [id]: cloneDocument(clipboard.design) }));
    setTemplateByPhoto(current => ({ ...current, [id]: clipboard.templateId }));
    if (id === activeId) {
      setCaptionDraft(null);
      setEditingGroupId(undefined);
      setSelectedLayerIds([]);
      currentDocument.current = cloneDocument(resolved);
    }
    setMessage(`已将排版粘贴到 ${target.fileName} · 可撤销`);
  }

  const batchTargets = useMemo(() => {
    if (!showBatchSync && !pendingTemplate) return;
    const targets = pendingTemplate ? scopes.selected : scopes.selected.filter(photo => photo.id !== activeId);
    return { photos: targets, documents, rawDocuments, templates: templateByPhoto, resolve: resolveBrowserLayout };
  }, [showBatchSync, pendingTemplate, scopes.selected, activeId, documents, rawDocuments, templateByPhoto]);

  function commitBatch(plan: BatchPlan) {
    commitTransaction();
    const { changes, template, skipped } = plan;
    if (changes.length) {
      pushHistory(captureHistory(changes.map(item => item.photo.id)),
        template ? "批量套用 · " + template.name : changes[0].templateId ? "复制整套画布" : "批量复制指定设置");
      const active = changes.find(item => item.photo.id === activeId);
      if (active) {
        preparePhotoEdit(appShell.current);
        currentDocument.current = active.document;
        setSelectedLayerIds([]);
        setCaptionDraft(null);
      }
      const updates = new Map(changes.map(item => [item.photo.id, item]));
      setDocuments(current => ({
        ...current, ...Object.fromEntries(changes.map(item => [item.photo.id, item.document])),
      }));
      if (changes.some(item => item.templateId)) {
        setTemplateByPhoto(current => {
          const next = { ...current };
          for (const item of changes) if (item.templateId) next[item.photo.id] = item.templateId;
          return next;
        });
      }
      if (changes.some(item => item.photo !== photoIndex.get(item.photo.id))) {
        setPhotos(current => current.map(photo => {
          const item = updates.get(photo.id);
          return item && item.photo !== photoIndex.get(photo.id) ? { ...photo, overrides: item.photo.overrides } : photo;
        }));
      }
      if (template) setTemplatePrefs(current => recordRecentTemplate(current, template.id));
    }
    setPendingTemplate(undefined);
    setShowBatchSync(false);
    const action = template ? `已应用“${template.name}”到` : "已将设置复制到";
    const outcome = changes.length ? `${action} ${changes.length} 张照片 · 可撤销` : "目标照片没有变化";
    setMessage(skipped ? `${outcome}，跳过 ${skipped} 个图层` : outcome);
  }

  function updateCurrentTemplate() {
    if (!activePhoto || !activeDocument) return;
    if (activeTemplateRecord?.sourceId) {
      setMessage("外部源模板为只读，请使用「另存为模板」保存你的修改");
      return;
    }
    const orientation = photoOrientation(activePhoto);
    setTemplates((current) => current.map((template) => template.id === activeTemplate ? {
      ...template,
      cover: activePhoto.thumbnailDataUrl,
      layouts: { ...template.layouts, [orientation]: cloneDocument(activeDesign) },
      updatedAt: Date.now(),
    } : template));
    setMessage(`已更新当前模板的${orientation === "landscape" ? "横图" : "竖图"}布局与封面`);
  }

  function saveNewTemplate() {
    if (!activePhoto || !activeDocument) return;
    const issue = templateNameError(templateName, templates);
    if (issue) { setMessage(issue); return; }
    const orientation: Orientation = photoOrientation(activePhoto);
    const template: TemplateRecord = {
      id: `template-${crypto.randomUUID()}`,
      name: templateName.trim(),
      description: `${orientation === "landscape" ? "横图" : "竖图"}布局，自定义模板`,
      builtIn: false,
      cover: activePhoto.thumbnailDataUrl,
      layouts: { [orientation]: cloneDocument(activeDesign) },
      updatedAt: Date.now(),
    };
    setTemplates((current) => [...current, template]);
    setTemplateByPhoto((current) => ({ ...current, [activeId]: template.id }));
    setShowTemplateDialog(false);
    setTemplateName("");
    setMessage(`已保存新模板“${template.name}”`);
  }

  function renameTemplate(id: string, name: string) {
    const issue = templateNameError(name, templates, id);
    if (issue) { setMessage(issue); return; }
    setTemplates((current) => current.map((template) => template.id === id ? { ...template, name, updatedAt: Date.now() } : template));
    setMessage(`已重命名模板“${name}”`);
  }

  function updateTemplateMeta(id: string, patch: TemplateMetaPatch) {
    setTemplates((current) =>
      current.map((template) => {
        if (template.id !== id) return template;
        const next: TemplateRecord = { ...template, updatedAt: Date.now() };
        if (patch.description !== undefined) next.description = patch.description;
        if (patch.category !== undefined) next.category = patch.category;
        if (patch.tags !== undefined) {
          if (patch.tags.length) next.tags = patch.tags;
          else delete next.tags;
        }
        return next;
      }),
    );
  }

  function duplicateTemplate(id: string) {
    const source = allTemplates.find((template) => template.id === id);
    if (!source) return;
    const name = copyTemplateName(source.name, allTemplates);
    const copy: TemplateRecord = { ...structuredClone(source), id: `template-${crypto.randomUUID()}`, name, builtIn: false, updatedAt: Date.now() };
    delete copy.sourceId;
    setTemplates(current=>[...current,copy]);
    setMessage(`已复制模板“${name}”`);
    return {id:copy.id,name};
  }

  async function removeCustomSource(sourceId: string, keepFavorites: boolean) {
    const sourceItems = allTemplates.filter((item) => item.sourceId === sourceId);
    const toKeep = keepFavorites
      ? sourceItems.filter((item) => templatePrefs.favorites.includes(item.id))
      : [];
    const defaultBelongedToSource = sourceItems.some(item => item.id === preferredTemplateId);

    const removed = await templateSources.removeSource(sourceId);
    if (!removed) return false;

    const promotedMap: Record<string, string> = {};
    if (toKeep.length) {
      const existing = [...localTemplatesRef.current];
      const promoted: TemplateRecord[] = [];
      for (const item of toKeep) {
        const name = templateNameError(item.name, existing) ? copyTemplateName(item.name, existing) : item.name;
        const copy: TemplateRecord = {
          ...structuredClone(item),
          id: `template-${crypto.randomUUID()}`,
          name,
          builtIn: false,
          updatedAt: Date.now(),
        };
        delete copy.sourceId;
        promotedMap[item.id] = copy.id;
        existing.push(copy);
        promoted.push(copy);
      }
      setTemplates((current) => [...current, ...promoted]);
      setTemplatePrefs(current => remapTemplatePreferences(current, promotedMap));
    }
    if (promotedMap[preferredTemplateId]) {
      setDefaultTemplateId(promotedMap[preferredTemplateId]);
    } else if (defaultBelongedToSource) {
      setDefaultTemplateId(builtInDefaultTemplateId(officialCatalog));
    }
    return true;
  }

  function deleteTemplate(id: string) {
    const remainingLocal = localTemplatesRef.current.filter((template) => template.id !== id);
    setTemplates(remainingLocal);
    const allRemaining = [...remainingLocal, ...templateSources.syncedTemplates];
    setTemplatePrefs(prefs => pruneTemplatePreferences(prefs, allRemaining));
    if (defaultTemplateId === id) setDefaultTemplateId(builtInDefaultTemplateId(officialCatalog));
    setTemplateByPhoto((current) => Object.fromEntries(Object.entries(current).filter(([, templateId]) => templateId !== id)));
    setMessage("已删除模板，已套用到照片的内容保持不变");
  }

  function resetTemplate(id: string) {
    const original = builtInTemplates(officialCatalog).find((template) => template.id === id);
    if (!original) return;
    setTemplates((current) => current.map((template) => template.id === id ? original : template));
    setOverrideBases(current=>Object.fromEntries(Object.entries(current).filter(([key])=>key!==id)));
    setMessage(`已重置“${original.name}”，现有照片保持不变`);
  }

  function restoreTemplates(decisions: ImportDecision[], backupDefaultId: string, restoreDefault: boolean) {
    // A shared template may still have the ID of a mounted, read-only source.
    const sourceIds = new Set(templateSources.syncedTemplates.map(template => template.id));
    const result = importTemplates(templates, decisions, sourceIds);
    setTemplates(result.templates);
    if (restoreDefault && result.idMap[backupDefaultId]) setDefaultTemplateId(result.idMap[backupDefaultId]);
    setMessage(`已导入 ${result.imported} 个模板`);
  }

  function addLayer(source: LayerSource) {
    if ((activeDocument?.layers.length ?? 0) >= 100) { setMessage("每张照片最多支持 100 个文字图层"); return; }
    const added = nextLayer(source, activeDocument?.layers.length ?? 0);
    if (source === "custom" && activeDocument) {
      const caption = createCaptionDraft(added, activeDocument);
      setCaptionDraft({ photoId: activeId, layer: caption });
      setSelectedLayerIds([caption.id]);
      chooseTool("watermark");
      setContentFocus(value => value + 1);
      return;
    }
    updateDocument((draft) => { draft.layers.push(added); });
    setSelectedLayerIds([added.id]);
    chooseTool("watermark");
  }

  function deleteSelectedLayers() {
    if (!selectedLayers.length || !activeDocument || selectionLocked(activeDocument, selectedLayerIds)) return;
    updateDocument(draft => {
      draft.layers = draft.layers.filter(item => !selectedLayerIds.includes(item.id));
      pruneLayoutRules(draft);
      pruneLayerGroups(draft);
    });
    setSelectedLayerIds([]);
  }

  function setPhotoOverrides(photoId: string, values: PhotoMetadata) {
    if (!photoIndex.has(photoId)) return;
    pushHistory(captureHistory([photoId]), "修改拍摄参数");
    setPhotos(current => current.map(photo => photo.id === photoId
      ? { ...photo, overrides: { ...photo.overrides, ...values } } : photo));
  }

  function updatePhotoOverride(source: LayerSource, value?: string) {
    if (!activePhoto || source === "custom" || isGraphicSource(source) || activePhoto.overrides?.[source] === value || (activeDocument && selectionLocked(activeDocument, selectedLayerIds))) return;
    if (activeDocument && protectedFields(activeDocument).has(source)) {
      setMessage("此参数也用于已锁定的水印，请先解锁相关图层");
      return;
    }
    setPhotoOverrides(activePhoto.id, { [source]: value });
  }

  function createLayerGroup() {
    if (!activeDocument) return;
    const next = cloneDocument(activeDesign);
    if (!groupLayers(next, selectedLayerIds, crypto.randomUUID())) return;
    setEditingGroupId(undefined);
    replaceActiveDocument(next);
    setSelectedLayerIds(groupMembers(next, selectedLayerIds[0]));
  }

  function removeLayerGroup() {
    if (!activeDocument) return;
    const next = cloneDocument(activeDesign);
    if (!ungroupLayers(next, selectedLayerIds)) return;
    setEditingGroupId(undefined);
    replaceActiveDocument(next);
  }

  function toggleGroupEditing() {
    if (!activeDocument) return;
    if (editingGroupId) {
      setSelectedLayerIds(activeDocument.layers.filter(layer => layer.groupId === editingGroupId).map(layer => layer.id));
      setEditingGroupId(undefined);
    } else {
      const group = selectedGroup(activeDocument, selectedLayerIds);
      if (group) { setEditingGroupId(group); setSelectedLayerIds([selectedLayerIds[0]]); }
    }
  }

  function rememberProject(path: string, name: string, photo?: PhotoAsset, design?: EditorDocument) {
    const item = { path, name, openedAt: Date.now() };
    const next = [item, ...recentProjectsRef.current.filter(entry => entry.path !== path)].slice(0, 12);
    recentProjectsRef.current = next;
    setRecentProjects(next);
    try {
      localStorage.setItem(recentProjectsKey, JSON.stringify(next));
      storageError("projects", "");
    } catch {
      storageError("projects", "最近项目列表暂未保存，项目文件已经保留。");
      return;
    }
    if (!photo || !design) return;
    // Thumbnails are local conveniences. A late result must never resurrect
    // a removed project, replace a newer cover, or interrupt a project save.
    void documentPreviewImage(design, { ...photo, profile }, new AbortController().signal, 112)
      .then(cover => {
        if (!cover || cover.length >= 20000 || !recentProjectsRef.current.includes(item)) return;
        const updated = recentProjectsRef.current.map(entry => entry === item ? { ...item, cover } : entry);
        localStorage.setItem(recentProjectsKey, JSON.stringify(updated));
        recentProjectsRef.current = updated;
        setRecentProjects(updated);
      }).catch(() => { /* Keep the name and path if preview rendering or storage is unavailable. */ });
  }

  function removeRecentProjects(paths: string[]) {
    const removed = new Set(paths);
    const next = recentProjectsRef.current.filter(item => !removed.has(item.path));
    recentProjectsRef.current = next;
    setRecentProjects(next);
    try { localStorage.setItem(recentProjectsKey, JSON.stringify(next)); storageError("projects", ""); }
    catch { storageError("projects", "最近项目列表未能保存，重新启动后可能仍显示旧记录。"); }
  }

  async function deleteProjectFile(path: string): Promise<void> {
    if (!isNative || importBusy.current || exportBusy.current || loadState === "loading" || sessionWriteBlocked.current) {
      throw new Error("请等待当前操作完成后再删除项目文件");
    }
    importBusy.current = true; setProjectBusy(true); setProjectError(""); setProjectStatus("");
    try {
      commitTransaction();
      const result = await invoke<{deleted: boolean; currentProject: boolean}>("delete_project_file", {
        path, currentPath: projectInfo?.path || null, currentId: projectInfo?.id ?? null,
      });
      if (result.currentProject && projectInfo) {
        const info: ProjectInfo = {id: projectInfo.id, name: projectInfo.name, path: ""};
        restoredSession.current = {...restoredSession.current, projectInfo: info};
        setProjectInfo(info);
        setProjectDirty(photos.length + missingPhotos.length > 0);
      }
      removeRecentProjects([path, ...(result.currentProject && projectInfo?.path ? [projectInfo.path] : [])]);
      const status = `${result.deleted ? "项目文件已删除" : "项目文件已不存在，已移除最近记录"}，原图和当前编辑内容已保留。${result.currentProject ? "下次保存时请重新选择项目文件位置。" : ""}`;
      setProjectStatus(status); setMessage(status);
    } catch (error) {
      throw new Error(`删除项目文件失败：${String(error)}`);
    } finally { importBusy.current = false; setProjectBusy(false); }
  }

  async function saveCurrentProject(name: string, asNew=false): Promise<boolean> {
    if(!isNative || importBusy.current || exportBusy.current || loadState==="loading" || sessionWriteBlocked.current)return false;
    importBusy.current=true;setProjectBusy(true);setProjectError("");setProjectStatus("正在准备项目文件…");
    try {
      commitTransaction();
      const { project, content } = encodePhotoProject(captureSession(), name, asNew ? undefined : projectInfo?.id);
      let destination=asNew?undefined:projectInfo?.path;
      if(!destination) {
        const safeName=[...project.name.replace(/[<>:"/\\|?*\u0000-\u001f]/gu,"_")].slice(0,100).join("") || "未命名项目";
        const chosen=await save({title:"保存映框项目",defaultPath:`${safeName}.yingkuang.json`,filters:[{name:"映框项目",extensions:["json"]}]});
        if(typeof chosen!=="string"){setProjectStatus("");return false;}
        destination=projectFilePath(chosen);
      }
      const digest=await savedProjectDigest(project);
      await invoke("write_project_file",{path:destination, content});
      const info={id:project.id,name:project.name,path:destination,savedDigest:digest};
      const hasLaterEdits = latestProjectRevision.current !== projectRevision;
      digestTarget.current = { revision: projectRevision, info };
      restoredSession.current={...restoredSession.current,projectInfo:info};
      setProjectInfo(info);
      setProjectDirty(hasLaterEdits);
      rememberProject(destination,project.name,activePhoto,activeDocument);
      setShowProjectDialog(false);
      setProjectStatus("");
      setMessage(hasLaterEdits ? "已保存上一次修改，后续更改尚未保存" : `已保存项目“${project.name}”`);
      return true;
    } catch (error) {
      setProjectError(`保存项目失败：${String(error)}`);
      setProjectStatus("");
      // Quick saves stay in the editor. Only open the retry UI on failure.
      if (!showProjectDialog && !pendingProjectSwitch && !closeDialog) setQuickSaveFailed(true);
      return false;
    }
    finally{importBusy.current=false;setProjectBusy(false);}
  }

  async function projectNeedsSave() {
    const session=captureSession();
    if(projectInfo?.path && projectInfo.savedDigest)return await projectDigest(session)!==projectInfo.savedDigest;
    return session.paths.length>0 || !!session.collages?.length;
  }

  async function requestWindowClose() {
    if (!isNative || closeOperation.current) return;
    // A native close request need not blur the active collage text field.
    // Finish its edit before capturing the session and checking the digest.
    if (collageFlush.current && !exportBusy.current) {
      const ready = flushSync(() => collageFlush.current?.());
      if (ready === false) return;
    }
    closeOperation.current = true; setCloseSaving(true);
    try {
      commitTransaction();
      flushSessionSave();
      if (sessionStore.pending) await sessionStore.pending.catch(() => {});
      setCloseError("");
      if (importBusy.current || exportBusy.current || loadState === "loading" || projectBusy || compressionBusy || editorRef.current?.isInteracting()) {
        setCloseDialog("busy"); return;
      }
      if (sessionWriteBlocked.current || sessionPersistError.current) {
        setCloseError(sessionPersistError.current || "工作记录需要先备份恢复。"); setCloseDialog("recovery"); return;
      }
      // Waiting for the digest is not an active import/export. Keep input
      // locked while verifying, without flashing a misleading busy decision.
      if (await projectNeedsSave()) { setCloseDialog("dirty"); return; }
      setCloseDialog(undefined);
      await closeProtectedWindow();
    } catch (error) { setCloseError(String(error)); setCloseDialog("recovery"); }
    finally { closeOperation.current = false; setCloseSaving(false); }
  }

  async function finishWindowClose(saveFirst: boolean) {
    if (closeOperation.current) return;
    closeOperation.current = true; setCloseSaving(true); setCloseError("");
    try {
      if (saveFirst && !await saveCurrentProject(projectInfo?.name ?? "未命名项目")) return;
      flushSessionSave();
      if (sessionStore.pending) await sessionStore.pending;
      await closeProtectedWindow();
    } catch (error) { setCloseError(`无法退出：${String(error)}`); }
    finally { closeOperation.current = false; setCloseSaving(false); }
  }

  useWindowClose(isNative, requestWindowClose, message => storageError("windowClose", message));
  useEffect(() => {
    if (closeAfterWork && !exportRunning && !exportChecking && !projectBusy && !compressionBusy && loadState !== "loading" && !importBusy.current && !exportBusy.current) {
      setCloseAfterWork(false); setCloseDialog(undefined); void requestWindowClose();
    }
  }, [closeAfterWork, exportRunning, exportChecking, projectBusy, compressionBusy, loadState]);

  async function preparePhotoProject(path: string, cancelled = () => false): Promise<PreparedProject | undefined> {
    const project=resolveProjectLocations(parsePhotoProject(await invoke<string>("read_project_file",{path})),path);
    if(cancelled())return;
    setProjectStatus(`正在检查原图 0/${project.session.paths.length}…`);
    const report=await inspectPhotoPaths(project.session.paths,sourcePath=>invoke<InspectReport>("inspect_images_resilient",{paths:[sourcePath]}),{
      activePath:project.session.activePath,cancelled,
      onProgress:(completed,total)=>setProjectStatus(`正在检查原图 ${completed}/${total}…`),
    });
    if(!report)return;
    return {project,path,photos:report.items,failures:report.failures};
  }

  async function performProjectSwitch(action: ProjectSwitch, reloadTarget = false) {
    if(importBusy.current || exportBusy.current)return;
    importBusy.current=true;setProjectBusy(true);setProjectError("");
    try {
      flushSessionSave();
      if (sessionStore.pending) await sessionStore.pending;
      if(action.kind==="open" && reloadTarget) {
        // Saving can replace this very file, including through a path alias or
        // an unnamed project's save chooser. Never apply its pre-save snapshot.
        const prepared=await preparePhotoProject(action.prepared.path);
        if(!prepared)return;
        action={kind:"open",prepared};
      }
      const saved=action.kind==="open"?migrateSessionTemplateReferences(action.prepared.project.session,templateReferences.current):{paths:[]} as SessionSnapshot;
      const nextPhotos=action.kind==="open"?action.prepared.photos.map(photo=>({...photo,fileName:saved.fileNamesByPath?.[photo.path]??photo.fileName,overrides:saved.overridesByPath?.[photo.path],crop:saved.cropsByPath?.[photo.path]})):[];
      const nextDocuments:Record<string,EditorDocument>={},nextTemplates:Record<string,string>={};
      for(const photo of nextPhotos) {
        const templateId=saved.templateIdsByPath?.[photo.path] ?? defaultTemplateId;
        const template=allTemplates.find(template=>template.id===templateId) ?? allTemplates.find(template=>template.id===defaultTemplateId) ?? allTemplates[0];
        nextDocuments[photo.id]=saved.documentsByPath?.[photo.path] ?? documentFromTemplate(template,photo);
        nextTemplates[photo.id]=saved.documentsByPath?.[photo.path] ? templateId : template.id;
      }
      const active=nextPhotos.find(photo=>photo.path===saved.activePath) ?? nextPhotos[0];
      const nextCheckedIds=nextPhotos.filter(photo=>saved.checkedPaths?.includes(photo.path)).map(photo=>photo.id);
      const nextMissingPhotos=action.kind==="open"?action.prepared.failures:[];
      const nextLibrary = unpackLibrary(saved);
      const nextExportSettings={...defaultExport,...saved.exportSettings,suffixMode:saved.exportSettings?.suffixMode ?? (saved.exportSettings?"custom":"template")};
      // Optional fields are hydrated on open. Compare later edits against that
      // same workspace representation, rather than treating defaults as edits.
      const digest=action.kind==="open"?await projectDigest(captureWorkspaceSnapshot({
        photos:nextPhotos,checkedIds:nextCheckedIds,documents:nextDocuments,activeId:active?.id??"",activePath:active?.path??"",
        saved,missingPhotos:nextMissingPhotos,templateByPhoto:nextTemplates,collageLibrary:nextLibrary,exportSettings:nextExportSettings,referenceEpoch:templateReferenceEpoch(templateReferences.current),
      })):undefined;
      const info:ProjectInfo=action.kind==="open"?{id:action.prepared.project.id,name:action.prepared.project.name,path:action.prepared.path,savedDigest:digest}:{id:crypto.randomUUID(),name:action.name,path:""};
      for(const photo of photos)releaseBrowserPhoto(photo.id);
      restoredSession.current={...saved,projectInfo:info};
      setPhotos(nextPhotos);setDocuments(nextDocuments);currentDocument.current=active?nextDocuments[active.id]:undefined;
      setTemplateByPhoto(nextTemplates);
      setCollageLibrary(nextLibrary);
      setMissingPhotos(nextMissingPhotos);setCheckedIds(nextCheckedIds);setImportSummary(undefined);setFocusMode(false);setBrowse(false);setShowInfo(false);
      setActiveId(active?.id ?? "");setSelectedLayerIds([]);setEditingGroupId(undefined);setPhotoFilter(emptyPhotoFilter);clearHistory();
      setExportSettings(nextExportSettings);
      setSelectedExportPresets([]);lastFailedExports.current=[];setExportResult(null);setExportIssues([]);
      setProjectInfo(info);setProjectDirty(false);setWorkspaceEpoch(value=>value+1);setLoadState("idle");setDirectoryRelink(undefined);setPendingProjectSwitch(undefined);setShowProjectDialog(false);setProjectStatus("");
      if(action.kind==="open")rememberProject(action.prepared.path,info.name,active,active && nextDocuments[active.id]);
      setMessage(action.kind==="open"?`已打开项目“${info.name}”：${nextPhotos.length} 张可用照片${action.prepared.failures.length?`，${action.prepared.failures.length} 张原图需要重新定位`:""}`:`已新建项目“${info.name}”`);
    }catch(error){setPendingProjectSwitch(undefined);setProjectStatus("");setProjectError(`切换项目失败，当前工作已保留：${String(error)}`);setShowProjectDialog(true);}
    finally{importBusy.current=false;setProjectBusy(false);}
  }

  async function openPhotoProject(path?: string) {
    if(!isNative || importBusy.current || exportBusy.current || loadState==="loading" || sessionWriteBlocked.current)return;
    importBusy.current=true;setShowProjectDialog(true);setProjectBusy(true);setProjectReading(true);setProjectError("");setProjectStatus("正在读取项目…");projectCancelRequested.current=false;
    let action:ProjectSwitch|undefined;
    try {
      const chosen=path ?? await open({title:"打开映框项目",multiple:false,directory:false,filters:[{name:"映框项目",extensions:["json"]}]});
      if(typeof chosen!=="string")return;
      const prepared=await preparePhotoProject(chosen,()=>projectCancelRequested.current);
      if(!prepared)return;
      action={kind:"open",prepared};
      const needsSave=await projectNeedsSave();if(projectCancelRequested.current)return;
      if(needsSave){setPendingProjectSwitch(action);setShowProjectDialog(false);action=undefined;}
    }catch(error){setProjectError(`打开项目失败，当前工作已保留：${String(error)}`);}
    finally{importBusy.current=false;setProjectBusy(false);setProjectReading(false);setProjectStatus(projectCancelRequested.current?"已停止读取，当前工作保持不变":"");}
    if(action)await performProjectSwitch(action);
  }

  async function newPhotoProject(name: string) {
    const title=name.trim() || "未命名项目";
    if(title.length>120){setProjectError("项目名称须为 1–120 个字符");return;}
    if(!isNative || importBusy.current || exportBusy.current || sessionWriteBlocked.current)return;
    const action:ProjectSwitch={kind:"new",name:title};
    let ready=false;importBusy.current=true;setProjectBusy(true);setProjectError("");
    try{if(await projectNeedsSave()){setPendingProjectSwitch(action);setShowProjectDialog(false);}else ready=true;}
    catch(error){setProjectError(String(error));}
    finally{importBusy.current=false;setProjectBusy(false);}
    if(ready)await performProjectSwitch(action);
  }

  async function saveBeforeProjectSwitch() {
    const action=pendingProjectSwitch;if(!action)return;
    if(await saveCurrentProject(projectInfo?.name ?? "未命名项目"))await performProjectSwitch(action,true);
  }

  async function selectOutputDirectory() {
    if (!isNative) {
      setExportSettings((current) => ({ ...current, directory: "浏览器下载目录" }));
      return;
    }
    try {
      const path = await open({ directory: true, multiple: false, title: "选择导出文件夹" });
      if (typeof path === "string") { setExportSettings((current) => ({ ...current, directory: path })); setExportIssues(current=>current.filter(issue=>issue.field!=="directory")); }
    } catch(error) {
      const message=`无法选择输出文件夹：${String(error)}`;
      if(showContactSheet)throw Error(message);
      setExportIssues(current=>[...current.filter(issue=>issue.field!=="directory"),{field:"directory",message}]);
    }

  }

  async function startExport(retryPaths?: Set<string>,prepared?:ExportJob[]) {
    if (exportBlockedReason || exportBusy.current || compressionBusy) return;
    const batch = prepared||retryPaths?undefined:buildPresetBatch({ photos:deliveryPhotos, documents:editableDocuments, activeId:deliveryCurrentId, checkedIds, settings:deliverySettings, templates:allTemplates, templateByPhoto },exportPresets.presets,selectedExportPresets);
    const retry = retryPaths ? lastFailedExports.current.map(job=>({...job,request:retryExportRequest(job.request,retryPaths)})).filter(job=>job.request.items.length) : null;
    const jobs = prepared ?? retry ?? batch?.jobs??[];
    const issues = prepared ? [] : retry ? (jobs.length ? [] : [{field:"range" as const,message:"没有可重试的失败项"}]) : batch?.issues??[];
    function reportIssues(issues: ExportIssue[]) {
      setExportIssues(issues);
      if (!retry) setShowExport(true);
      setMessage(issues[0].message);
    }
    if (issues.length) { reportIssues(issues);return; }
    setExportIssues([]);
    if (!isNative) { closeExport();setMessage("导出设置已保存");return; }
    exportBusy.current=true;setExportChecking(true);
    const preflights: ExportPreflight[] = [];
    try {
      if (!retry&&!prepared) {
        const items=jobs.flatMap(job=>job.request.items);
        await ensureFontsLoaded(items.flatMap(item=>item.document.layers.filter(layer=>!isNonTextSource(layer.source) && isVisible(layer,item.document.regions)).map(layer=>layer.fontFamily)));
        const byPath=new Map(photos.map(photo=>[photo.path,photo]));
        for (const {request} of jobs) for (const item of request.items) {
          const photo=byPath.get(item.path);
          if(photo) {
            const frozenPhoto={...photo,overrides:item.overrides,crop:item.crop};
            item.document = prepareExportDocument(item.document, frozenPhoto, request.settings);
          }
        }
      }
      for (const job of jobs) {
        const preflight=await invoke<ExportPreflight>("preflight_export",{request:job.request});
        preflights.push(preflight);
        if(!preflight.ready) {
          if (!prepared && !retry) setChangedPaths(preflight.changedSources ?? []);
          const errors=(preflight.errors.length?preflight.errors:["导出预检未通过"]).map(message=>job.name?`${job.name}：${message}`:message);
          if(prepared)throw Error(errors.join("；"));
          reportIssues(errors.map(message=>({field:"preflight",message})));setExportChecking(false);exportBusy.current=false;return;
        }
      }
    } catch(error) {
      const message=`预检失败：${String(error)}`;
      if(prepared){setExportChecking(false);exportBusy.current=false;throw Error(message);}
      reportIssues([{field:"preflight",message}]);setExportChecking(false);exportBusy.current=false;return;
    }
    setExportChecking(false);closeExport();setShowPreview(false);setExportResult(null);setShowContactSheet(false);
    const startedAt=performance.now();setExportStartedAt(startedAt);setExportRunning(true);setExportCancelling(false);exportCancelRequested.current=false;
    const total=jobs.reduce((sum,job)=>sum+job.request.items.length,0);
    setExportProgress({current:1,completed:0,total,fileName:"准备导出",succeeded:0,failed:0,skipped:0,stage:"preflight"});
    try {
      const result=await runExportBatch(jobs,{
        execute:async job=>{const runId=crypto.randomUUID();exportRunId.current=runId;return invoke<ExportSummary>("export_images",{request:job.request,runId});},
        cancelled:()=>exportCancelRequested.current,
        warnings:preflights.flatMap(preflight=>preflight.warnings ?? []),
        onStart:(job,summary)=>{
          exportBatchProgress.current={total,offset:summary.succeeded+summary.failed+summary.skipped,succeeded:summary.succeeded,failed:summary.failed,skipped:summary.skipped,name:job.name};
        },
      });
      lastFailedExports.current=result.retries;setExportResult(result.summary);
      setMessage(result.summary.cancelled?"导出已取消，已完成的文件会保留":`导出完成：成功 ${result.summary.succeeded} 张`);
    } catch(error) {
      setMessage(`导出失败：${String(error)}`);
      setExportResult({elapsedMs:performance.now()-startedAt,total,succeeded:0,failed:total,skipped:0,cancelled:false,outputDirectory:jobs[0]?.request.settings.directory ?? "",failures:[{fileName:"导出任务",path:"",reason:String(error)}],warnings:[]});
    } finally {
      exportBusy.current=false;exportBatchProgress.current=null;setExportRunning(false);setExportCancelling(false);
    }
  }

  async function prepareContactSheet(layout: ContactSheetLayout, range: ReviewRange, edit: Composition, page?: number, suffix?: string) {
    const order = orderedPhotos(scopes, range, edit.ids);
    const capacity = pageCapacity(layout);
    const startIndex = page === undefined ? 0 : page * capacity;
    const selected = page === undefined ? order : order.slice(startIndex, startIndex + capacity);
    const settings: ExportSettings = { ...exportSettings, size: "original", targetKb:undefined, minQuality:undefined,
      metadata:"none", includeGps:false, suffixMode:"custom", suffix:"-拼图", range:"all" };
    const sheetDocuments = Object.fromEntries(selected.filter(photo => editableDocuments[photo.id]).map(photo =>
      [photo.id, contactSheetDocument(editableDocuments[photo.id], layout.useTemplate)]));
    const plan = buildExportPlan({photos:selected,documents:sheetDocuments,activeId,checkedIds,settings});
    const issue = plan.issues.find(issue=>issue.field!=="directory");
    if (issue) throw Error(issue.message);
    if (plan.items.length !== selected.length) throw Error("拼图中有照片未就绪，请重新选片");
    const families = new Set(edit.marks.filter(mark=>isPrintableMark(mark)&&mark.source!=="signatureImage").map(mark=>mark.fontFamily));
    for (const item of plan.items) {
      for (const layer of item.document.layers) {
        if (!isNonTextSource(layer.source) && isVisible(layer,item.document.regions)) families.add(layer.fontFamily);
      }
    }
    await ensureFontsLoaded([...families]);
    const output = planSheet(layout, selected, sheetDocuments);
    if (output.issue) throw Error(output.issue);
    return buildContactSheetJobs(plan.items,settings,output.layout,{
      prepareCell(item, index, cell, caption) {
        const photo = { ...selected[index], overrides: item.overrides, crop: item.crop };
        try {
          return prepareCellDocument(item.document, photo, cell, caption, settings);
        } catch (error) {
          throw Error(`拼图第 ${startIndex + index + 1} 格（${photo.fileName}）排版失败，${String(error)}`);
        }
      },
      boxes:output.boxes, suffix, placements:selected.map(photo=>edit.placements[photo.id]),marks:edit.marks,signature:sheetSignature(selected),startIndex
    });
  }
  async function previewContactSheet(layout:ContactSheetLayout,range:ReviewRange,page:number,edit:Composition){
    setCompressionBusy(true);
    try{
      const jobs=await prepareContactSheet(layout,range,edit,page);
      return await invoke<string>("preview_contact_sheet",{request:jobs[0].request});
    }finally{setCompressionBusy(false);}
  }
  async function exportContactSheet(layout:ContactSheetLayout,range:ReviewRange,edit:Composition){
    setCompressionBusy(true);
    let jobs:ExportJob[];
    try{jobs=await prepareContactSheet(layout,range,edit);}finally{setCompressionBusy(false);}
    await startExport(undefined,jobs);
  }
  async function exportCollages(entries: DraftEntry[]) {
    if (!entries.length || compressionBusy || exportBusy.current) return;
    setCompressionBusy(true);
    const jobs: ExportJob[] = [];
    try {
      const byPath = new Map(photos.map(photo => [photo.path, photo]));
      for (const [index, entry] of entries.entries()) {
        const { draft, missing } = readCollage(entry, byPath);
        if (missing) throw Error(`${entry.name} 有 ${missing} 张照片不可用，请先补齐或重新选片`);
        try {
          const prepared = await prepareContactSheet(draft.layout, draft.range, draft, undefined, draftSuffix(entry.name, index));
          jobs.push(...prepared.map(job => ({...job,name:entry.name})));
        } catch (cause) {
          throw Error(`${entry.name}：${cause instanceof Error ? cause.message : String(cause)}`);
        }
      }
    } finally { setCompressionBusy(false); }
    // The existing queue preflights every job before starting any writes.
    await startExport(undefined, jobs);
  }
  async function generateCompressionPreview(job: ExportJob):Promise<CompressionPreviewResult>{
    const source=job.request.items[0];if(!source)throw Error("当前没有可预览的照片");
    const request=createExportRequest([source],job.request.settings);
    setCompressionBusy(true);
    try{
      const item=request.items[0],photo=photos.find(photo=>photo.path===item.path);if(!photo)throw Error("预览照片已不在当前项目中");
      await ensureFontsLoaded(item.document.layers.filter(layer=>!isNonTextSource(layer.source)&&isVisible(layer,item.document.regions)).map(layer=>layer.fontFamily));
      const frozen={...photo,overrides:item.overrides,crop:item.crop};
      item.document = prepareExportDocument(item.document, frozen, request.settings);
      return await invoke<CompressionPreviewResult>("preview_jpeg",{request});
    }finally{setCompressionBusy(false);}
  }
  function renderCompressionPreview(job: ExportJob, issues: ExportIssue[]) {
    if (!isNative || job.request.settings.format !== "jpeg") return null;
    const item = job.request.items[0];
    return <CompressionPreview key={JSON.stringify([job.name,item?.path])} fingerprint={JSON.stringify([item, job.request.settings])}
      disabled={!item || compressionBusy || exportChecking || issues.some(issue => issue.field !== "directory")}
      onGenerate={() => generateCompressionPreview(job)} />;
  }
  async function cancelExport() {
    if (!isNative || exportCancelling) return;
    setExportCancelling(true);
    exportCancelRequested.current=true;
    try {
      await invoke("cancel_export");
    } catch (error) {
      setExportCancelling(false);
      exportCancelRequested.current=false;
      setMessage(`取消失败：${String(error)}`);
    }
  }

  function closeExport() {
    if (exportChecking) return;
    setShowExport(false);
    setReviewExport(undefined);
    setReviewPhotoId(undefined);
    setExportIssues([]);
    setChangedPaths([]); setExcludedPaths([]);
  }

  function countCheckedMissingOriginals() {
    if (!missingPhotos.length) return 0;
    const savedChecks = new Set(restoredSession.current.checkedPaths);
    return missingPhotos.filter(photo => savedChecks.has(photo.path)).length;
  }

  const exportRange = photos.length + missingPhotos.length === 1 ||
    (exportSettings.range === "selected" && !selectedCount && !countCheckedMissingOriginals())
    ? "current" : exportSettings.range;
  const exportCount = exportRange === "selected" ? selectedCount : photos.length;
  const exportLabel = exportRange === "current" ? "导出当前" :
    exportRange === "selected" && !exportCount ? "检查缺图" : `导出 ${exportCount} 张`;
  const excludesCurrent = exportRange === "selected" && !checkedSet.has(activeId);
  const syncCount = selectedCount - (checkedSet.has(activeId) ? 1 : 0);

  function openExport(range?: ReviewRange, reviewedId?: string) {
    commitTransaction();
    setReviewPhotoId(reviewedId);
    // A proof follows the photograph the editor was inspecting. The job
    // still owns ordering and scope; an excluded anchor falls back to item 1.
    const anchor = reviewedId ? photoIndex.get(reviewedId) : activePhoto;
    setProofKey(anchor?.path || anchor?.id);
    setReviewExport(range);
    setChangedPaths([]); setExcludedPaths([]);
    setPreviewPresetId("");
    setExportTab("image");
    if (!range && exportRange !== exportSettings.range) setExportSettings(current => ({ ...current, range: exportRange }));
    setExportIssues([]);
    setShowExport(true);
  }

  function chooseExportTab(tab:"image"|"naming"){
    const area=exportBody.current?.querySelector<HTMLElement>(".export-main");
    if(area) exportScroll.current[exportTab]=area.scrollTop;
    setExportTab(tab);
  }
  function editExportIssue() {
    const field = visibleExportIssues[0]?.field;
    setExportTab(field === "suffix" ? "naming" : "image");
    requestAnimationFrame(() => {
      const presetIssue = selectedExportPresets.length > 0 && (field === "longEdge" || field === "quality" || field === "suffix");
      const selector = presetIssue ? '.preset-multiple-toggle'
        : field === "suffix" ? '[aria-label="文件名后缀"]'
        : field === "longEdge" ? '[role="combobox"][aria-label="成品尺寸"]'
        : field === "quality" ? '.export-compression summary' : '.directory-picker';
      const fieldToFocus = exportBody.current?.querySelector<HTMLElement>(selector);
      if (fieldToFocus?.classList.contains("directory-picker")) {
        const review = exportBody.current?.querySelector<HTMLElement>(".export-review");
        if (review) review.scrollTop = 0;
      }
      fieldToFocus?.focus();
    });
  }

  // Exact dimensions and presets can change the margin sizes. Both the proof
  // and the queued job must start with the authored fonts, before fitting.
  const exportBatchPlan = useMemo(() => showExport ? buildPresetBatch({
    photos: deliveryPhotos,
    documents: editableDocuments,
    activeId: deliveryCurrentId,
    checkedIds,
    settings: deliverySettings,
    templates:allTemplates,
    templateByPhoto,
  },exportPresets.presets,selectedExportPresets,false) : emptyExportBatch, [showExport, deliveryCurrentId, checkedIds, editableDocuments, deliverySettings, deliveryPhotos, allTemplates, templateByPhoto,exportPresets.presets,selectedExportPresets]);
  const previewIndex = Math.max(0, selectedExportPresets.indexOf(previewPresetId));
  const changedPhoto = changedPaths.length ? photos.find(photo => photo.path === changedPaths[0]) : undefined;
  const exportPlan = exportBatchPlan.plans[previewIndex] ?? exportBatchPlan.plan;
  const proof = useMemo(() => makeDeliveryProof(exportBatchPlan.jobs[previewIndex],deliveryPhotos,proofKey),
    [exportBatchPlan.jobs,previewIndex,deliveryPhotos,proofKey]);
  const deliveryCount = exportBatchPlan.jobs.reduce((sum, job) => sum + job.request.items.length, 0);
  const hiddenExportCount = filtersActive ? exportPlan.items.filter(item => !visiblePhotoKeys.has(item.path || item.previewPhotoId || "")).length : 0;
  let missingExportCount = 0;
  if (showExport && !useListOrder && deliveryRange === "all") missingExportCount = missingPhotos.length;
  if (showExport && !useListOrder && deliveryRange === "selected") missingExportCount = countCheckedMissingOriginals();
  const visibleExportIssues = [
    ...exportBatchPlan.issues.filter(issue=>issue.field!=="directory"),
    ...exportIssues.filter((issue) => issue.field === "preflight" || issue.field === "directory"),
  ];

  useLayoutEffect(() => {
    if (exportChecking || !showExport || !exportIssues.length) return;
    const issues = exportBody.current?.querySelector<HTMLElement>(".export-issues");
    issues?.focus({ preventScroll: true });
    issues?.scrollIntoView({ block: "nearest" });
  }, [exportIssues, exportChecking, showExport]);

  const activeTemplateRecord = allTemplates.find((item) => item.id === activeTemplate);
  // Older sessions saved measured positions. Recognize a snapshot matching
  // the template's render, but never write transient fallback metrics to it.
  const { activeBaseline, legacyBaseline } = useMemo(() => {
    if (!activePhoto || !activeTemplateRecord) return {};
    const original = documentFromTemplate(activeTemplateRecord, activePhoto);
    const rendered = resolveBrowserLayout(original, activePhoto);
    return { activeBaseline: editableLayout(original, rendered), legacyBaseline: rendered };
  }, [activePhoto, activeTemplateRecord, fontRevision]);
  const templatePhotoModified = useMemo(() => !!activeDocument && !!activeBaseline &&
    !sameLayoutValue(activeDesign, activeBaseline) && !sameLayoutValue(activeDesign, legacyBaseline),
    [activeDocument, activeDesign, activeBaseline, legacyBaseline]);

  function focusInWorkspace(selector:string) {
    requestAnimationFrame(()=>{
      const targets=appShell.current?.querySelectorAll<HTMLElement>(selector);
      const item=Array.from(targets??[]).find(node=>node.getClientRects().length && !node.closest("[inert],[hidden]") && !node.matches(":disabled"));
      item?.focus({preventScroll:true});
      item?.scrollIntoView({block:"nearest",inline:"nearest"});
    });
  }

  // An explicit operation on the current photo may target a photo outside
  // the filter. Range selection remains constrained to the visible order.
  function togglePhotoCheck(id: string) {
    if (visiblePhotoIds.has(id)) toggleChecked(id);
    else setCheckedIds(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);
  }

  function advancePhoto(direction:"next"|"previous"|"first"|"last") {
    const current=visiblePhotos.findIndex(photo=>photo.id===activeId);
    const forward=direction==="next"||direction==="first";
    const index=direction==="first"||direction==="last"||current<0
      ? forward?0:visiblePhotos.length-1 : current+(forward?1:-1);
    const target=visiblePhotos[index];
    if(!target||target.id===activeId)return;
    activatePhoto(target.id);
    if(overview)focusInWorkspace(".grid-viewport");
    else pendingCanvasFocus.current = target.id;
  }

  function focusTool(next: InspectorTab) {
    commitTransaction();
    if (next==="template" && ui.libraryVisible && !focusMode && !overview) {
      setLibraryTab("template");
    } else chooseTool(next);
    if(next==="template") {
      requestAnimationFrame(()=>{
        const panel=appShell.current?.querySelector(".template-section");
        const button=panel?.querySelector<HTMLButtonElement>(".template-card.active") ?? panel?.querySelector<HTMLButtonElement>(".template-card, .template-toolbar button");
        button?.focus();
      });
    }else if(next==="frame") {
      focusInWorkspace("#panel-frame details[open] input[type=range]");
      if(ui.collapsedFrameSections?.length===3)focusInWorkspace("#panel-frame summary");
    }else{
      requestAnimationFrame(()=>{
        const panel=appShell.current?.querySelector<HTMLElement>(".watermark-layers");
        const selected=panel?.querySelector<HTMLButtonElement>(".layer-main[aria-pressed=true]");
        const button=selected??panel?.querySelector<HTMLButtonElement>(".layer-main");
        if(button?.getClientRects().length)button.focus();
        else panel?.querySelector<HTMLButtonElement>(".fold-layers,.parameter-picker-trigger")?.focus();
      });
    }
  }
  function openCommands(){
    if(workspaceCovered||editorRef.current?.isInteracting())return;
    commitTransaction();setShowCommands(true);
  }
  function exitPreview(editId?: string) {
    if (!editId || editId === activeId) leaveProof(appShell.current);
    setShowPreview(false);
    setPreviewStart(undefined);
    if (editId) switchView(false, editId);
  }

  function openPreview(startAt?: string) {
    if (editorRef.current?.isInteracting()) return;
    commitTransaction();
    const inList = !startAt || visiblePhotoIds.has(startAt);
    setPreviewStart(startAt);
    setPreviewRange(overview && customOrder && visiblePhotos.length && inList ? "filtered" : "all");
    setStartPreviewFullscreen(false);
    setShowPreview(true);
  }
  const [locateRequest, requestLocate] = useReducer((n: number) => n + 1, 0);
  const outsideFilter = !!activePhoto && !visiblePhotoIds.has(activePhoto.id);
  function locateCurrentPhoto() {
    if (!outsideFilter) {
      requestLocate();
      return;
    }
    // Never discard a working filter just because the user pressed a shortcut.
    const filters = appShell.current?.querySelector<HTMLDetailsElement>(".photo-filters");
    if (filters) {
      filters.open = true;
      focusInWorkspace(".photo-filters .clear-and-locate");
    }
  }

  const canAccessProjects=isNative&&sessionReady&&loadState!=="loading"&&!importing&&!projectBusy&&!sessionWriteBlocked.current;
  const commandActions: Actions={
    commands:openCommands,
    help:()=>{commitTransaction();setShowKeyboardHelp(true);},
    settings:()=>{commitTransaction();interfaceSettings.setOpen(true);},
    manager:()=>{commitTransaction();setShowTemplateManager(true);},
    profile:()=>{commitTransaction();setShowPersonalProfile(true);},
    fullscreen: activeDocument && activePhoto ? () => {
      commitTransaction(); setPreviewStart(undefined); setPreviewRange("all"); setStartPreviewFullscreen(true); setShowPreview(true);
    } : undefined,
    preview:activeDocument ? openPreview:undefined,
    focus: activePhoto && !overview ? toggleFocusMode : undefined,
    exitFocus: overview ? () => switchView(false) : focusMode && !selectedLayerIds.length ? toggleFocusMode : undefined,
    returnToCanvas: activePhoto?()=>focusInWorkspace(overview?".grid-viewport":".design-canvas"):undefined,
    locate: activePhoto && !overview && !focusMode ? locateCurrentPhoto : undefined,
    grid: activePhoto ? () => switchView(!overview) : undefined,
    detail: overview ? () => switchView(false) : undefined,
    info: activePhoto ? toggleInfo : undefined,
    importPhotos: loadState !== "loading" && sessionReady ? () => handleImport() : undefined,
    importFolder: loadState !== "loading" && sessionReady ? () => handleImport("folder") : undefined,
    find: activePhoto ? () => {
      switchView(true);
      focusInWorkspace(".grid-search input");
    } : undefined,
    collage:(activePhoto||collageLibrary.entries.length)&&isNative&&!exportBlockedReason&&!compressionBusy?()=>{commitTransaction();setShowContactSheet(true);}:undefined,
    checkPhotos:activePhoto&&sessionReady&&loadState!=="loading"?()=>{commitTransaction();setShowPhotoIssues(true);}:undefined,
    copyLayout:activeDocument&&(!overview||visiblePhotoIds.has(activeId))?()=>copyLayout(activeId):undefined,
    pasteLayout:clipboard&&activeDocument&&(!overview||visiblePhotoIds.has(activeId))?()=>pasteLayout(activeId):undefined,
    batch:activePhoto&&activeDocument&&syncCount>0?()=>{commitTransaction();setShowBatchSync(true);}:undefined,
    crop:activePhoto?()=>{commitTransaction();setShowCrop(true);}:undefined,
    templates:activeDocument ? ()=>focusTool("template"):undefined,
    frame:activeDocument ? ()=>focusTool("frame"):undefined,
    layers:activeDocument ? ()=>focusTool("watermark"):undefined,
    parameter:activeDocument?()=>{
      chooseTool("watermark");
      requestAnimationFrame(()=>appShell.current?.querySelector<HTMLButtonElement>(".parameter-picker-trigger")?.click());
    }:undefined,
    caption:activeDocument?()=>addLayer("custom"):undefined,
    edit:activeDocument?()=>{
      const fromList=document.activeElement?.closest<HTMLElement>("[data-layer-id]")?.dataset.layerId;
      const id=fromList??selectedLayerIds[0];
      if(id)editContent(id);
      else focusTool("watermark");
    }:undefined,
    split:activePhoto&&!focusMode&&!overview?toggleLibrary:undefined,
    panel:activePhoto?toggleInspector:undefined,
    fit:activePhoto&&!overview?()=>editorRef.current?.fit():undefined,
    check:activePhoto && (!overview||visiblePhotoIds.has(activeId))?()=>togglePhotoCheck(activeId):undefined,
    all:visiblePhotos.length?selectAllVisible:undefined,
    none:visiblePhotos.length?()=>selectVisible("none"):undefined,
    invert:visiblePhotos.length?()=>selectVisible("invert"):undefined,
    first:visiblePhotos.length?()=>advancePhoto("first"):undefined,
    last:visiblePhotos.length?()=>advancePhoto("last"):undefined,
    next:visiblePhotos.length?()=>advancePhoto("next"):undefined,
    previous:visiblePhotos.length?()=>advancePhoto("previous"):undefined,
    exportPhotos: activePhoto && !exportBlockedReason ? openExport : undefined,
    open: canAccessProjects ? () => { commitTransaction(); void openPhotoProject(); } : undefined,
    save: canAccessProjects ? ()=> {void saveCurrentProject(projectInfo?.name ?? "未命名项目",false);} : undefined,
    saveAs: canAccessProjects ? ()=> {void saveCurrentProject(projectInfo?.name ?? "未命名项目",true);} : undefined,
    history: activePhoto ? openHistory : undefined,
    undo: () => { commitTransaction(); undo(); },
    redo: () => { commitTransaction(); redo(); },
  };

  useWorkspaceShortcuts(appShell, {
    actions:commandActions, mode:ui.keymap,
    blocked: () => workspaceCovered || !!photoMenu || !!editorRef.current?.isInteracting(),
    moveSelection: !overview&&activePhoto&&activeDocument&&selectedLayers.length ? (x,y)=>{
      if (!selectionLocked(activeDocument,selectedLayerIds)) {
        updateLayers(moveSelection(selectedLayers,calculateGeometry(activePhoto,activeDocument),{x,y}));
      }
    }:undefined,
  });

  function acceptOriginal(candidate: PhotoAsset) {
    const before = photoIndex.get(candidate.id);
    const design = editableDocuments[candidate.id];
    if (!before || !design || before.path !== candidate.path) return;
    commitTransaction();
    const after = { ...candidate, fileName: before.fileName, overrides: before.overrides, crop: before.crop };
    const next = reorientBrowserTemplateDocument(allTemplates.find(t => t.id === templateByPhoto[before.id]), before, after, design);
    releaseBrowserPhoto(before.id);
    const changed = new Set([candidate.id]);
    history.retain(entry => retainHistoryPhotos(entry, changed));
    setHistoryRevision(value => value + 1);
    setPhotos(current => current.map(photo => photo.id === before.id ? after : photo));
    setDocuments(current => ({ ...current, [before.id]: next }));
    currentDocument.current = next;
    setActiveId(before.id);
    setSelectedLayerIds([]);
    setReviewPhoto(undefined);
    setShowPreview(false);
    closeExport();
    setMessage(`已重新载入 ${before.fileName}，请核对裁切和水印`);
  }

  function saveLayout(next: UiPreferences) {
    try { interfaceSettings.save(next); }
    catch { setMessage("无法保存工作区设置，请检查本机存储空间"); }
  }

  const separate = ui.libraryVisible && !focusMode && !overview;
  const infoVisible = showInfo || overview;
  const infoShortcut = ui.keymap === "vim" ? "Shift + I" : "I";
  const tool = separate && inspectorTab === "template" ? "frame" : inspectorTab;
  const drafting = !!captionDraft && selectedLayerIds.length === 1
    && selectedLayerIds[0] === captionDraft.layer.id && captionDraft.photoId === activeId;
  // Until the first input, only the inspector knows about the draft.
  const inspectedDocument = drafting && activeDocument
    ? { ...activeDocument, layers: [...activeDocument.layers, captionDraft.layer] } : activeDocument;

  function cancelCaption() {
    if (!drafting) return;
    setCaptionDraft(null);
    setSelectedLayerIds([]);
  }

  function commitCaption(patches: LayerPatch[]) {
    const patch = patches[0]?.patch;
    if (!drafting || !patch?.customValue?.trim()) return;
    updateDocument(draft => { draft.layers.push({ ...captionDraft.layer, ...patch }); });
    setCaptionDraft(null);
  }

  function switchView(grid: boolean, id?: string) {
    if (!activePhoto || editorRef.current?.isInteracting()) return;
    commitTransaction();
    if (grid!==overview)preparePhotoRoute(appShell.current,grid,id??activeId);
    if (id && id !== activeId) activatePhoto(id);
    if (grid) {
      cancelCaption();
      setFocusMode(false);
    }
    setBrowse(grid);
    if (!grid) pendingCanvasFocus.current = id ?? activeId;
  }

  function toggleInfo() {
    if (overview) { toggleInspector(); return; }
    commitTransaction();
    if (!ui.inspectorVisible) {
      prepareReframe(appShell.current);
      saveLayout({ ...ui, inspectorVisible: true });
    }
    setShowInfo(!showInfo || !ui.inspectorVisible);
  }

  function chooseTool(next: InspectorTab) {
    if (overview) setBrowse(false);
    setShowInfo(false);
    if (!ui.inspectorVisible) {
      prepareReframe(appShell.current);
      saveLayout({ ...ui, inspectorVisible: true });
    }
    if (next !== "watermark") cancelCaption();
    setInspectorTab(next);
    if (next === "watermark") setLibraryTab("elements");
    if (next === "template") setLibraryTab("template");
  }

  function selectLayers(ids: string[]) {
    setCaptionDraft(null);
    setSelectedLayerIds(ids);
    if (ids.length) {
      chooseTool("watermark");
    }
  }

  function locateIssue(photoId: string, layerId: string, cursor: CheckCursor) {
    const target = editableDocuments[photoId];
    const layer = target?.layers.find(item => item.id === layerId);
    if (!layer) return;
    setShowPhotoIssues(false);
    setReviewCursor(cursor);
    setFocusMode(false);
    activatePhoto(photoId);
    selectLayers([layerId]);
    if (layer.locked) return;
    // The closing modal first restores its trigger. Then put the caret in
    // the chosen value, even when the inspector was on the layout page.
    requestAnimationFrame(() => {
      if (currentDocument.current === target) setContentFocus(value => value + 1);
    });
  }

  function editContent(id: string) {
    const layer = activeDocument?.layers.find(layer => layer.id === id);
    if (!layer) return;
    if (layer.locked) { selectLayers([id]); return; }
    if (layer.groupId) setEditingGroupId(layer.groupId);
    selectLayers([id]);
    setContentFocus(value => value + 1);
  }
  useEffect(() => {
    if (!contentFocus) return;
    const input = appShell.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      ".selected-layer-panel textarea, .metadata-value-field input, .profile-source-field button");
    input?.focus();
    if (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement) input.select();
  }, [contentFocus]);

  function toggleFocusMode() {
    if (!activePhoto || editorRef.current?.isInteracting()) return;
    commitTransaction();
    prepareReframe(appShell.current);
    setFocusMode(value => !value);
    appShell.current?.querySelector<HTMLElement>(".design-canvas")?.focus({ preventScroll: true });
  }

  function toggleInspector() {
    prepareReframe(appShell.current);
    const focused = document.activeElement?.matches(":focus-visible");
    const label = ui.inspectorVisible ? "展开属性侧栏" : "收起属性侧栏";
    saveLayout({ ...ui, inspectorVisible: !ui.inspectorVisible });
    if (focused) requestAnimationFrame(() => appShell.current
      ?.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)?.focus({preventScroll:true}));
  }

  function toggleLibrary() {
    prepareReframe(appShell.current);
    const target = separate ? "展开左侧面板" : "合并资源面板";
    const focused = document.activeElement;
    const fromKeyboard = focused?.matches(":focus-visible");
    if (separate) {
      if (libraryTab === "template") setInspectorTab("template");
      else if (inspectorTab === "frame") setInspectorTab("watermark");
    } else {
      setLibraryTab(tool === "watermark" ? "elements" : "template");
      if (tool === "template") setInspectorTab("frame");
    }
    setShowInfo(false);
    saveLayout({ ...ui, libraryVisible: !separate, inspectorVisible: true });
    if (fromKeyboard) requestAnimationFrame(() => appShell.current
      ?.querySelector<HTMLButtonElement>(`button[aria-label="${target}"]`)?.focus({preventScroll:true}));

  }

  function browseTemplates() {
    if (separate) setLibraryTab("template");
    else chooseTool("template");
  }

  function saveTemplateAs() {
    commitTransaction();
    setTemplateName(`${activeTemplateRecord?.name ?? "相框"} 副本`);
    setShowTemplateDialog(true);
  }

  const gallery = activePhoto && <TemplateBrowser historyRevision={historyRevision} blocked={workspaceCovered || !!photoMenu || photoDragging} view={templateView} onView={setTemplateView} onAdjust={()=>focusTool("frame")} templates={allTemplates} sources={templateSources.sources} activeId={activeTemplate}
    defaultId={defaultTemplateId} photo={activePhoto} modified={templatePhotoModified}
    favorites={templatePrefs.favorites} recent={templatePrefs.recent} onToggleFavorite={handleToggleFavoriteTemplate}
    selected={selectedCount > 1 || !checkedSet.has(activeId) ? selectedCount : 0}
    onDefault={setDefaultTemplateId} onManage={() => setShowTemplateManager(true)}
    onBatch={template => { commitTransaction(); setPendingTemplate(template); }}
    onApply={template => applyTemplate(template, [activeId])}
    onUpdate={updateCurrentTemplate} onSave={saveTemplateAs} />;

  const layers = <WatermarkLayers document={activeDocument} authored={activeDesign} photo={activePhoto} selectedIds={selectedLayerIds}
    snapEnabled={snapEnabled} onToggleSnap={() => setSnapEnabled(value => !value)}
    onFill={fields => { commitTransaction(); setFillTarget({ photoId: activeId, fields }); }}
    onBrowseFrames={() => { setTemplateView({ ...templateView, source: "noExif" }); browseTemplates(); }}
    visible compact={!separate} onEdit={editContent} onOpenProfile={() => setShowPersonalProfile(true)}
    onSelect={(id, extend) => {
      if (!activeDocument) return;
      setCaptionDraft(null);
      setSelectedLayerIds(current => selectGroupedLayer(activeDocument, current, id, extend, false, editingGroupId));
      chooseTool("watermark");
    }}
    onSelectionChange={selectLayers} onPatch={updateLayers} onAdd={addLayer} />;

  function selectionActions() {
    return (["all", "invert", "none"] as const).map((mode, index) =>
      <button key={mode} type="button" disabled={mode === "none" ? !visibleSelectedCount : !visiblePhotos.length}
        onClick={event => {
          selectVisible(mode);
          const menu = event.currentTarget.closest("details");
          if (menu) { menu.open = false; menu.querySelector("summary")?.focus(); }
        }}>{(filtersActive ? ["全选结果", "反选结果", "取消结果"] : ["全选", "反选", "取消选择"])[index]}</button>);
  }

  const clearBatchDisabled = (!photos.length && !missingPhotos.length) || loadState === "loading" || exportRunning;

  function selectAllVisible() {
    selectVisible("all");
  }

  function renderStrip(controls: ReactNode) {
    return (
        <PhotoFilmstrip count={photos.length} multipleIncoming={(importProgress?.total ?? 0) > 1}
          layout={ui.filmstripLayout} showLibrary={separate}
          locateRequest={locateRequest} onLocate={locateCurrentPhoto} outsideFilter={outsideFilter}
          onLayout={filmstripLayout => saveLayout({ ...ui, filmstripLayout })}
          divider={<PanelDivider dimension="filmstripHeight" preferences={ui} onSave={saveLayout} />}
          onSelectVisible={selectAllVisible}
          onRemoveHint={() => setMessage("如需移除照片，请打开胶片栏的「更多」菜单")}
          overview={overview} controls={controls} size={tileSize} onSize={setTileSize} focused={focusMode}
          onOverview={switchView}
          navigation={focusMode && photos.length > 1 && <FocusNavigation
            count={visiblePhotos.length} index={visiblePhotos.findIndex(photo => photo.id === activeId)}
            checked={checkedSet.has(activeId)} onCheck={() => togglePhotoCheck(activeId)}
            onMove={advancePhoto} filtered={customOrder} />}
          filters={!!photos.length && <details className="photo-filters" data-photo-menu>
              <summary title="筛选与排序" aria-label="筛选与排序"><Funnel aria-hidden /><span>筛选</span>{filtersActive ? ` · ${visiblePhotos.length}/${photos.length}` : ""}<CaretUp aria-hidden="true" /></summary>
              <div className="photo-filter-popover"><PhotoFilterFields value={photoFilter} onChange={setPhotoFilter} />
                {customOrder && <div className="photo-filter-status"><p role="status">显示 {visiblePhotos.length} / {photos.length} 张{outsideFilter ? "，当前编辑照片在筛选外" : ""}</p>
                  <button type="button" disabled={!visiblePhotos.length} onClick={event => {
                    const menu = event.currentTarget.closest("details")!;
                    menu.open = false; menu.querySelector("summary")?.focus();
                    setPreviewStart(undefined);setPreviewRange("filtered"); setStartPreviewFullscreen(false); setShowPreview(true);
                  }}>按此顺序预览</button>
                  {outsideFilter && !overview && <button type="button" className="clear-and-locate" onClick={event => {
                    event.currentTarget.closest("details")!.open = false;
                    setPhotoFilter({ ...emptyPhotoFilter, sort: photoFilter.sort, descending: photoFilter.descending });
                    requestLocate();
                  }}>清除筛选并定位</button>}
                  <button type="button" onClick={() => setPhotoFilter(emptyPhotoFilter)}>清除筛选</button></div>}
              </div>
            </details>}
          selection={(photos.length > 1 || overview || customOrder) &&
            <details className="photo-action-menu selection-menu" data-photo-menu>
              <summary className="photo-selection-summary" aria-label="照片选择操作" title="选择可见照片、反选或取消选择">
                <strong>已勾选 {selectedCount} / {photos.length}</strong>
                {hiddenSelectedCount > 0 && <span>含筛选外 {hiddenSelectedCount} 张</span>}
                <CaretUp aria-hidden />
              </summary>
              <div className="photo-action-options photo-selection-actions" role="group" aria-label="照片批量选择">{selectionActions()}</div>
            </details>
          }
          actions={<>
            {(photos.length>0||missingPhotos.length>0)&&<button className="library-check-button" title="检查照片" type="button" aria-label="检查照片" disabled={loadState==="loading"||exportRunning} onClick={()=>{commitTransaction();setShowPhotoIssues(true);}}><WarningCircle aria-hidden="true" /><span>检查</span></button>}
            {activeDocument && syncCount > 0 && <button className="library-batch-button" type="button"
              aria-label={`批量复制设置，同步到另外 ${syncCount} 张照片`}
              title={`批量复制设置 · 将当前设置复制给另外 ${syncCount} 张已勾选照片`}
              onClick={() => { commitTransaction(); setShowBatchSync(true); }}>
              <Copy aria-hidden /><span>同步到 {syncCount} 张</span>
            </button>}
            <div className="library-footer">
              <details className="photo-action-menu" data-photo-menu>
                <summary aria-label="更多照片移除操作" title="更多照片操作" aria-disabled={clearBatchDisabled} tabIndex={clearBatchDisabled ? -1 : 0} onClick={event => { if (clearBatchDisabled) event.preventDefault(); }}><DotsThree aria-hidden weight="bold" /></summary>
                <div className="photo-action-options">
                  <button className="library-remove-button" aria-label={photos.length === 1 ? "移除当前照片" : "移除已选"} type="button"
                    disabled={!photos.length || (photos.length > 1 && !selectedCount) || clearBatchDisabled}
                    onClick={event => {
                      const menu = event.currentTarget.closest("details")!;
                      menu.open = false; menu.querySelector("summary")?.focus();
                      setPendingRemoval({ ids: photos.length === 1 ? [activeId] : checkedIds, missingPaths: [] });
                    }}><Trash />{photos.length === 1 ? "移除当前照片" : `移除已勾选 ${selectedCount} 张`}</button>
                  {(photos.length !== 1 || !!missingPhotos.length) && <button className="library-clear-button" type="button" disabled={clearBatchDisabled} onClick={event => { const menu = event.currentTarget.closest("details")!; menu.open = false; menu.querySelector("summary")?.focus(); setPendingRemoval({ ids: photos.map(photo => photo.id), missingPaths: missingPhotos.map(photo => photo.path) }); }}><Trash /> 清空批次</button>}
                </div>
              </details>
            </div>
          </>}
          notice={(importing || !!importSummary || Object.values(storageErrors).some(Boolean) || !!missingPhotos.length) && <>
            {!importing && importSummary && <ImportNotice summary={importSummary} busy={loadState === "loading"}
              onOpen={() => setShowImportReport(true)} onDismiss={() => setImportSummary(undefined)} />}
            {importing && <ImportProgress progress={importProgress} stopping={importStopping}
              onStop={() => { importCancelRequested.current = true; setImportStopping(true); }} />}
            {Object.values(storageErrors).some(Boolean) && <div className="storage-notice" role="alert">{Object.entries(storageErrors).filter(([, error]) => error).map(([scope, error]) => <div key={scope}><p>{error}</p>
              {isNative && scope === "session" && !sessionWriteBlocked.current && !!photos.length &&
                <button className="button secondary" type="button" disabled={!sessionReady || importing || projectBusy} onClick={() => void saveCurrentProject(projectInfo?.name ?? "未命名项目", true)}>保存项目到文件</button>}
              {isNative && (scope === "session" || scope === "templates") && <button className="button secondary" type="button" disabled={!sessionReady || loadState === "loading"} onClick={() => beginStorageRecovery(scope)}>备份并恢复{scope === "session" ? "工作记录" : "模板库"}</button>}{scope === "defaultTemplate" && <button className="button secondary" type="button" onClick={retryDefaultTemplateSave}>重试保存默认模板</button>}</div>)}</div>}
            {!!missingPhotos.length && <details className="missing-photos"><summary>{missingPhotos.length} 张原图暂不可用，编辑已保留</summary><p>选择移动后的原图，或恢复原路径后重新导入。</p>{missingPhotos.map(item => <div key={item.path}><strong>{item.path.split(/[\\/]/).pop()}</strong><small title={item.path}>{item.path}</small><small>{item.reason}</small><button className="button secondary" type="button" disabled={loadState === "loading"} aria-label={`重新定位 ${item.path.split(/[\\/]/).pop()}`} onClick={() => void selectReplacementPhoto(item.path)}><FolderOpen /> 重新定位原图</button><button className="button secondary" type="button" disabled={loadState === "loading"} aria-label={`移除缺失记录 ${item.path.split(/[\\/]/).pop()}`} onClick={() => setPendingRemoval({ ids: [], missingPaths: [item.path] })}>移除记录</button>{relinkError?.path === item.path && <small className="field-message" role="alert">{relinkError.message}</small>}</div>)}</details>}
          </>}>
          {onPositionChange => <PhotoList locateRequest={locateRequest} onPositionChange={onPositionChange}
            textScale={ui.textScale} onCheck={toggleChecked} onExtend={extendChecked} onActivate={activatePhoto}
            photos={visiblePhotos} activeId={activePhoto?.id} empty={!photos.length ? (
              <button className="library-empty" type="button" onClick={() => handleImport()}><ImageSquare /><strong>还没有照片</strong><span>添加照片或导入整个文件夹</span></button>
            ) : <div className="photo-filter-empty"><strong>没有匹配的照片</strong><button className="button secondary" type="button" onClick={() => setPhotoFilter(emptyPhotoFilter)}>清除筛选</button></div>} renderPhoto={(photo, width)=>(
              <div key={photo.id} data-photo-context={photo.id} style={{ width }} className={`photo-row ${photo.id === activePhoto?.id ? "active" : ""} ${checkedSet.has(photo.id) ? "checked" : ""}`}>
                <button type="button" className="photo-check-button" aria-label={`${checkedSet.has(photo.id) ? "取消勾选" : "勾选"} ${photo.fileName}`} aria-pressed={checkedSet.has(photo.id)} onClick={event => toggleChecked(photo.id,event.shiftKey)}><span className="check-control" aria-hidden /></button>
                <button type="button" className="photo-open-button"
                  title={`${photo.fileName} · ${formatPixels(photo)} · 双击预览`}
                  aria-label={`预览 ${photo.fileName}`} aria-current={photo.id === activePhoto?.id ? "true" : undefined}
                  onDoubleClick={event => {
                    if (event.shiftKey || event.ctrlKey || event.metaKey) return;
                    setPreviewStart(undefined);setPreviewRange("all"); setStartPreviewFullscreen(false); setShowPreview(true);
                  }}
                  onClick={event => {
                    if (event.shiftKey || event.ctrlKey || event.metaKey) toggleChecked(photo.id, event.shiftKey);
                    else activatePhoto(photo.id);
                  }}>
                  <span className="strip-thumbnail">
                    <span className="strip-image" style={{ "--shot-ratio": photo.width / photo.height } as CSSProperties}>
                      <img src={photo.thumbnailDataUrl} alt="" loading="lazy" decoding="async" draggable={false} />
                      {photo.id === activePhoto?.id && <span aria-hidden className="strip-cursor" />}
                    </span>
                  </span>
                  <span className="photo-row-copy">
                    <strong title={photo.fileName}><PhotoName name={photo.fileName} /></strong>
                    <small>{pixelLabel(cropPixels(photo))}</small>
                  </span>
                </button>
              </div>
            )}/>}
        </PhotoFilmstrip>
    );
  }

  function showPhotoMenu(target: Element, x?: number, y?: number) {
    if (workspaceCovered || editorRef.current?.isInteracting() || !activePhoto) return false;
    const point = photoMenuPoint(target, activePhoto.id, x, y);
    if (!point || !photoIndex.has(point.id)) return false;
    setPhotoMenu(point);
    return true;
  }

  return (
    <PersonalProfileContext.Provider value={profile}><div ref={appShell} data-keymap={ui.keymap} data-motion={interfaceSettings.motion} style={interfaceStyle}
      onContextMenu={event => {
        if (event.target instanceof Element && showPhotoMenu(event.target, event.clientX, event.clientY)) {
          event.preventDefault();
        }
      }}
      className={`app-shell ${overview ? "is-browsing" : ""} ${photos.length === 1 && !customOrder ? "single-photo" : ""} ${separate ? "split-workspace" : "single-workspace"} ${activePhoto ? "has-photo" : "is-empty"} ${focusMode ? "is-focused" : ""} ${ui.inspectorVisible ? "" : "hide-inspector"} ${ui.textScale > 1 ? "large-ui-text" : ""} ${isNative ? "native-window" : ""}${previewFullscreen ? " preview-fullscreen" : ""}`} onKeyDown={event => {
      if (event.defaultPrevented || event.nativeEvent.isComposing) return;
      const target = event.target as HTMLElement;
      if (workspaceCovered || editorRef.current?.isInteracting()) return;
      if ((event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) && showPhotoMenu(target)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const command = event.ctrlKey || event.metaKey;
      if (target.closest("input, textarea, select, [role=combobox], [contenteditable=true]")) return;
      if (!target.closest(".design-canvas, .watermark-layers, .watermark-inspector, #tab-watermark, #tab-elements")) return;
      if (command && !event.altKey && event.key.toLowerCase() === "a" && activeDocument) {
        event.preventDefault(); selectLayers(activeDocument.layers.filter(layer => isVisible(layer, activeDocument.regions)).map(layer => layer.id)); return;
      }
      if (event.key === "Escape" && selectedLayerIds.length) { event.preventDefault(); selectLayers([]); return; }
      if (!selectedLayers.length || command || event.altKey) return;
      if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); deleteSelectedLayers(); return; }
      const directions: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      const direction = directions[event.key];
      if (direction && activePhoto && activeDocument) {
        event.preventDefault(); const step = event.shiftKey ? 10 : 1;
        updateLayers(moveSelection(selectedLayers, calculateGeometry(activePhoto, activeDocument), { x: direction[0] * step, y: direction[1] * step }));
      }
    }}>
      {photoDragging && <div className="photo-drop-overlay" role="status"><div><ImageSquare aria-hidden="true" /><strong>{dropBlockedReason || "松开鼠标，导入照片"}</strong><span>{isNative ? "支持 JPEG / PNG，也可拖入文件夹" : "支持 JPEG / PNG，可一次拖入多张"}</span></div></div>}
      <WindowChrome enabled={isNative} onClose={requestWindowClose} />
      <header className="app-header" data-window-drag={isNative ? "" : undefined}>
        <input ref={fileInput} className="visually-hidden" tabIndex={-1} type="file" aria-label="选择照片文件" accept="image/jpeg,image/png" multiple onChange={event => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ""; void importBrowserPhotos(files); }} />
        <input ref={(node) => { folderInput.current = node; node?.setAttribute("webkitdirectory", ""); }} className="visually-hidden" tabIndex={-1} type="file" aria-label="选择照片文件夹" accept="image/jpeg,image/png" multiple onChange={event => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ""; void importBrowserPhotos(files); }} />
        <div className="workspace-actions">
          <div className="brand-block"><img className="brand-mark" src={appIcon} alt="" /><h1>映框</h1></div>
          <span className="header-divider" />
          {activePhoto && <HeaderImport busy={loadState==="loading"} onImport={handleImport}
            onReview={isNative ? () => setReviewPhoto(activePhoto) : undefined} />}
          <button className="tool-button project-button" type="button" aria-label="项目管理" title="项目管理 (Ctrl/⌘+O 打开项目)" disabled={!isNative || !sessionReady || projectBusy || loadState==="loading" || !!sessionWriteBlocked.current}
            onClick={() => { if (editorRef.current?.isInteracting()) return; commitTransaction(); setProjectError(""); setProjectStatus(""); setShowProjectDialog(true); }}>
            <FolderOpen /><span>项目</span>
          </button>
          {isNative && photos.length > 0 && <button className="project-save-action icon-button" type="button" aria-label="保存当前项目文件" aria-describedby={projectSaveStatusId}
            disabled={!sessionReady || projectBusy || importing || exportRunning || !!sessionWriteBlocked.current}
            title={projectInfo?.path ? `${projectDirty ? "有未保存修改" : "已保存"} · ${projectInfo.path} (Ctrl/⌘+S)` : "保存为项目 (Ctrl/⌘+S)"}
            onClick={() => { if (!editorRef.current?.isInteracting()) void saveCurrentProject(projectInfo?.name ?? "未命名项目"); }}>
            <FloppyDisk aria-hidden /><span id={projectSaveStatusId} className={projectDirty ? "visually-hidden dirty" : "visually-hidden"}>{projectBusy ? "正在处理项目…" : !projectInfo?.path ? "保存为项目" : projectDirty ? "有未保存修改 · 保存" : "项目文件已保存"}</span>
          </button>}
          {activePhoto && <>
            <span className="header-divider" />
            <button className="icon-button" type="button" aria-label="撤销" title="撤销 (Ctrl/⌘+Z)" disabled={!canUndo} onClick={undo}><ArrowCounterClockwise /></button>
            <button className="icon-button" type="button" aria-label="重做" title="重做 (Ctrl/⌘+Shift+Z)" disabled={!canRedo} onClick={redo}><ArrowClockwise /></button>
            <button className="icon-button" type="button" aria-label="编辑历史" title="编辑历史"
              onClick={openHistory}><ClockCounterClockwise /></button>
          </>}
        </div>
        <div className="header-document">
        <div className="project-title">
          <strong title={[projectInfo?.name,activePhoto?.fileName].filter(Boolean).join(" · ")}>{[projectInfo?.name,activePhoto?.fileName].filter(Boolean).join(" · ")}</strong>
          {activePhoto && <span className="photo-index" title="当前编辑照片在项目中的位置">第 {photos.indexOf(activePhoto) + 1} 张 · 共 {photos.length} 张</span>}
          {outsideFilter && <span className="outside-filter">筛选外</span>}
          {activePhoto && <button className="current-photo-menu" type="button" aria-label="当前照片操作"
            aria-expanded={!!photoMenu&&photoMenu.id===activeId} aria-haspopup="menu" title="当前照片操作 · 复制或粘贴排版"
            onClick={event=>{if(photoMenu)setPhotoMenu(undefined);else showPhotoMenu(event.currentTarget);}}><CaretDown/></button>}
        </div>
        <Status messageId={messageId} saved={isNative && activePhoto ? sessionPersistError.current ? "自动保存失败" : snapshotSaving ? "正在保存会话…" : transactionStart.current ? "正在编辑" : projectInfo ? projectDirty ? "项目有修改" : "项目已保存" : "工作记录已保留" : undefined}
          message={message} error={loadState === "error"} busy={loadState === "loading"} />
        </div>
        <div className="header-actions">
          <CommandTrigger mode={ui.keymap} open={openCommands} />
          <ThemeControl theme={appearance} />
          {!activePhoto && <>
            <button className="tool-button header-tool" type="button" aria-label="个人署名与签名库" title="个人署名与签名库" onClick={() => setShowPersonalProfile(true)}><Signature /><span>署名</span></button>
            <InterfaceSettingsButton onClick={() => interfaceSettings.setOpen(true)} />
            <button type="button" className="icon-button quiet" aria-label="快捷键帮助" title="快捷键帮助 (?)" onClick={() => setShowKeyboardHelp(true)}><Keyboard /></button>
          </>}
          {(activePhoto || !!collageLibrary.entries.length) && <button className="tool-button header-tool" type="button" aria-label="拼图" title={exportBlockedReason || (collageLibrary.entries.length ? `拼图 · ${collageLibrary.entries.length} 份草稿` : "拼图")} disabled={!isNative || !!exportBlockedReason || exportRunning || compressionBusy}
            onClick={() => { commitTransaction(); setShowContactSheet(true); }}><SquaresFour /><span>拼图{collageLibrary.entries.length?` · ${collageLibrary.entries.length}`:""}</span></button>}
          {activePhoto && <>
            <span className="header-divider" />
            <button className="button secondary" type="button" aria-label="打开成品预览" title="成品预览 (F11 直接全屏预览)" disabled={!activeDocument}
              onClick={()=>openPreview()}><Eye aria-hidden />预览</button>
            {excludesCurrent && <span className="export-exclusion">不含当前</span>}
            <button className="button primary" type="button" aria-label="导出照片"
              aria-description={`${exportLabel}${excludesCurrent ? "，不含当前照片" : ""}`}
              title={exportBlockedReason || `${exportLabel}${excludesCurrent ? "，不含当前照片" : ""} (Ctrl/⌘+E)`}
              onClick={() => openExport()} disabled={!!exportBlockedReason}><DownloadSimple />{exportLabel}</button>
          </>}
        </div>
      </header>

      <main className="workbench" data-strip-layout={interfaceSettings.filmstripLayout}>
        {activePhoto && separate && <aside className="watermark-panel" aria-label="模板与水印元素">
          <WorkspaceTabs<LibraryTab> names={["template", "elements"]} value={libraryTab} label="模板与元素" onSelect={setLibraryTab}>
            <button type="button" className="icon-button quiet" aria-label="收起左侧面板" title="合并到右侧面板" onClick={toggleLibrary}><SidebarSimple /></button>
          </WorkspaceTabs>
          {libraryTab === "template" ? gallery : <div id="panel-elements" role="tabpanel" aria-labelledby="tab-elements">{layers}</div>}
          <PanelDivider dimension="libraryWidth" preferences={ui} onSave={saveLayout} />
        </aside>}

          <EditorWorkspace blocked={workspaceCovered||!!photoMenu} key={workspaceEpoch} photo={activePhoto} document={activeDocument} loading={loadState === "loading"}
            welcome={<Welcome sample={welcomeSample} onDemo={() => void openExample()} templates={allTemplates} defaultId={defaultTemplateId} onDefault={setDefaultTemplateId}
              onManage={() => setShowTemplateManager(true)} onImport={handleImport} recent={recentProjects}
              busy={!sessionReady || loadState === "loading" || projectBusy}
              onOpen={isNative ? path => void openPhotoProject(path) : undefined} />}
            focusMode={focusMode} onFocusMode={toggleFocusMode}
            overview={overview ? <PhotoGrid scrollMemory={overviewScroll} photos={visiblePhotos} active={activeId} checked={checkedSet} total={photos.length}
              size={tileSize} textScale={ui.textScale} query={photoFilter.query} onQuery={query => setPhotoFilter(filter => ({ ...filter, query }))}
              onClear={() => setPhotoFilter(emptyPhotoFilter)} onActivate={activatePhoto} onCheck={toggleChecked} onExtend={extendChecked}
              onSelectAll={selectAllVisible} onEdit={id => switchView(false,id)} /> : undefined}
            onRenderStrip={renderStrip}
            editorRef={editorRef} editingGroupId={editingGroupId}
            selectedLayerIds={selectedLayerIds} snapEnabled={snapEnabled} onSelectionChange={selectLayers} onEditContent={editContent}
            onLayersCommit={updateLayers} onArrangeCommit={arrangeLayers} />
        {activePhoto && activeDocument && <aside className={ui.inspectorVisible ? "inspector-panel" : "collapsed-inspector"} aria-label="编辑参数">
          <WorkspaceTabs<InspectorTab> names={separate ? ["frame", "watermark"] : ["template", "frame", "watermark"]}
            value={tool} label="编辑工具" vertical inactive={infoVisible || !ui.inspectorVisible} onSelect={chooseTool}>
            <div className="rail-actions">
              <button type="button" title="裁切与旋转" aria-label="裁切与旋转" className={activePhoto.crop ? "has-crop" : ""}
                onClick={() => { commitTransaction(); setShowCrop(true); }}><Crop /><span>裁切<span className="visually-hidden">与旋转</span></span></button>
              <button type="button" aria-label="个人署名与签名库" title="个人署名与签名库"
                onClick={() => setShowPersonalProfile(true)}><Signature /><span>署名</span></button>
              <button type="button" aria-label="照片信息" title={`照片信息 (${infoShortcut})`} aria-pressed={infoVisible && ui.inspectorVisible}
                onClick={toggleInfo}><Info /><span>信息</span></button>
            </div>
            <div className="rail-system">
              <button type="button" className="icon-button quiet" aria-label="快捷键帮助" title="快捷键帮助 (?)"
                onClick={() => { commitTransaction(); setShowKeyboardHelp(true); }}><Keyboard aria-hidden /></button>
              <InterfaceSettingsButton onClick={() => { commitTransaction(); interfaceSettings.setOpen(true); }} />
              <button type="button" aria-label={ui.inspectorVisible?"收起属性侧栏":"展开属性侧栏"}
                title={ui.inspectorVisible?"收起属性侧栏":"展开属性侧栏"}
                className={`icon-button quiet ${ui.inspectorVisible?"close-inspector":"restore-inspector"}`}
                onClick={toggleInspector}>{ui.inspectorVisible?<CaretRight />:<CaretLeft />}</button>
            </div>
          </WorkspaceTabs>
          {ui.inspectorVisible && <>
          {reviewCursor && !showPhotoIssues && !overview && (
            <IssueReviewBar cursor={reviewCursor} photos={photoIndex} documents={documents}
              onReturn={() => { commitTransaction(); setShowPhotoIssues(true); }}
              onEnd={() => setReviewCursor(undefined)} onLocate={locateIssue} />
          )}
          {!infoVisible && <ShotSummary photo={activePhoto} shortcut={infoShortcut} onShow={toggleInfo} />}
          {infoVisible ? <ShotDetails photo={activePhoto} template={activeTemplateRecord?.name}
            onReview={isNative ? () => setReviewPhoto(activePhoto) : undefined} /> : tool === "template" ? gallery : tool === "frame" ? <>
            <TemplateSummary photo={activePhoto} template={activeTemplateRecord} modified={templatePhotoModified} onBrowse={browseTemplates} onSave={saveTemplateAs} />
            <FrameInspector fontRevision={fontRevision} onInk={(ids,color) => {
                commitTransaction();
                updateLayers(ids.map(id => ({ id, patch: { color } })));
                setMessage(`已调整 ${ids.length} 项水印颜色 · 可撤销`);
              }} scrollPosition={frameScroll} linked={linkedMargins} setLinked={setLinkedMargins} design={activeDocument} photo={activePhoto} baseline={activeBaseline} collapsed={ui.collapsedFrameSections}
              onToggle={toggleFrameSection} onUpdate={updateDocument} onStart={beginTransaction} onEnd={commitTransaction} />
          </> : <>
            {!separate && layers}
            <LayerInspector view={layerView} document={inspectedDocument ?? activeDocument} authored={activeDesign} photo={activePhoto} selectedIds={selectedLayerIds}
              onOpenProfile={(marks) => setShowPersonalProfile(marks?"marks":true)} editingGroupId={editingGroupId} onGroup={createLayerGroup}
              onUngroup={removeLayerGroup} onEditGroup={toggleGroupEditing}
              onPatch={drafting ? commitCaption : updateLayers} onDelete={drafting ? cancelCaption : deleteSelectedLayers}
              draft={drafting} focusRequest={contentFocus} onCancelDraft={cancelCaption}
              onStart={beginTransaction} onEnd={commitTransaction} onOverride={updatePhotoOverride}
              onRange={changeDistributionRange} onClearRange={clearDistributionRange}
              onArrange={(action, reference) => editorRef.current?.arrange(action, reference)} />
          </>}
          <div className="inspector-footer">
            <span className="image-dimensions" title={`${formatPixels(activePhoto)} · sRGB 预览`}>
              <span>{dimensions(cropPixels(activePhoto),false)}</span>
              <span className="pixel-total">{pixelCount(cropPixels(activePhoto))}</span>
              <span className="pixel-profile">{activePhoto.crop ? "已裁切" : "sRGB"}</span>
            </span>
            {!focusMode && !overview && <button type="button" title={separate ? "合并模板和图层到右侧" : "将模板和图层固定在左侧"}
              aria-label={separate ? "合并资源面板" : "展开左侧面板"} aria-pressed={separate} onClick={toggleLibrary}>
              <SidebarSimple aria-hidden />{separate ? "合并面板" : "双栏编辑"}
            </button>}
          </div>
          <PanelDivider dimension="inspectorWidth" preferences={ui} onSave={saveLayout} />
          </>}
        </aside>}

      </main>

      {photoMenu && menuPhoto && !workspaceCovered && (
        <PhotoMenu point={photoMenu} photo={menuPhoto} checked={checkedSet.has(menuPhoto.id)} copied={clipboard}
          onClose={() => setPhotoMenu(undefined)}
          onEdit={() => switchView(false, menuPhoto.id)}
          onPreview={() => openPreview(menuPhoto.id)}
          onCheck={() => togglePhotoCheck(menuPhoto.id)}
          onCopy={() => copyLayout(menuPhoto.id)}
          onPaste={() => pasteLayout(menuPhoto.id)} />
      )}
      {pendingPaste && pastePhoto && (
        <ConfirmLayoutPaste fileName={pastePhoto.fileName}
          onCancel={() => setPendingPaste(undefined)}
          onConfirm={() => {
            setPendingPaste(undefined);
            pasteLayout(pendingPaste, true);
          }} />
      )}
      {showImportReport && importSummary && <ImportReport summary={importSummary} onClose={() => setShowImportReport(false)}
        onRetry={isNative ? () => {
          setShowImportReport(false);
          void importNativePhotos(importSummary.failures.map(entry => entry.path), true);
        } : undefined} />}
      <Suspense fallback={<div className="modal-backdrop" role="status">正在载入工具…</div>}>
      {fillTarget && fillPhoto && <FillMetadata fileName={fillPhoto.fileName} fields={fillTarget.fields}
        onClose={() => setFillTarget(undefined)}
        onSave={values => {
          setPhotoOverrides(fillTarget.photoId, values);
          setFillTarget(undefined);
          setMessage(`${fillPhoto.fileName} 已补充 ${Object.keys(values).length} 项参数 · 可撤销`);
        }} />}
      {showTemplateManager && <TemplateManager templates={allTemplates} officialCatalog={officialCatalog} overrideBases={overrideBases} updates={templateUpdates} sources={templateSources} onRemoveSource={removeCustomSource} defaultTemplateId={defaultTemplateId} activeTemplateId={activeTemplate} selectedPhotoCount={selectedCount > 1 || !checkedSet.has(activeId) ? selectedCount : 0} photo={activePhoto} preferences={templatePrefs} onPreferencesChange={setTemplatePrefs} onToggleFavorite={handleToggleFavoriteTemplate} onApply={template => applyTemplate(template, [activeId])} onApplyPartial={applyTemplatePartial} onBatch={template => { commitTransaction(); setPendingTemplate(template); }} onSetDefault={setDefaultTemplateId} onUpdateMeta={updateTemplateMeta} onDeriveOrientation={deriveTemplateOrientation} onClose={() => setShowTemplateManager(false)} onRename={renameTemplate} onDuplicate={duplicateTemplate} onDelete={deleteTemplate} onReset={resetTemplate} onImport={restoreTemplates} />}
      {showContactSheet&&<ContactSheetDialog initial={collageDraft.current} onKeep={value=>{collageDraft.current=value;}}
        library={collageLibrary} onLibrary={setCollageLibrary} flush={collageFlush} onExportDrafts={exportCollages}
        saving={snapshotSaving} saveError={storageErrors.session}
        onProfile={()=>setShowPersonalProfile(true)} collision={exportSettings.collision} keymap={ui.keymap} textScale={ui.textScale}
        sets={scopes} scopeLabel={scopeLabel} documents={editableDocuments} missing={missingPhotos.length} directory={exportSettings.directory} format={exportSettings.format} quality={exportSettings.quality} onDirectory={selectOutputDirectory} onFormat={format=>setExportSettings(current=>({...current,format,targetKb:undefined}))} onQuality={quality=>setExportSettings(current=>({...current,quality}))} onPreview={previewContactSheet} onExport={exportContactSheet} onClose={()=>setShowContactSheet(false)}/>}
      </Suspense>
      {showProjectDialog && <ProjectDialog dependencies={projectDependencies([...Object.values(rawDocuments),...collageLibrary.entries.map(sheet=>({layers:sheet.marks})),...missingPhotos.flatMap(photo=>{const doc=restoredSession.current.documentsByPath?.[photo.path];return doc?[doc]:[];})],projectFonts.fonts.map(font=>font.family),profile,missingPhotos.length,Object.fromEntries(projectFonts.fonts.map(font=>[font.family,font.label])))} photoCount={photos.length+missingPhotos.length} collageCount={collageLibrary.entries.length} relink={directoryRelink} onLocate={()=>void locateProjectDirectory()} onApplyRelink={()=>{try{restoreRelocatedPhotos(directoryRelink?.pairs??[]);setDirectoryRelink(undefined);setShowProjectDialog(false);}catch(error){setProjectError(String(error));}}} onCancelRelink={()=>setDirectoryRelink(undefined)} onPortable={name=>void savePortableProject(name)} project={projectInfo} dirty={projectDirty} busy={projectBusy} reading={projectReading} status={projectStatus} error={projectError} recent={recentProjects} onSave={(name,asNew)=>{void saveCurrentProject(name,asNew);}} onOpen={path=>{void openPhotoProject(path);}} onNew={name=>{void newPhotoProject(name);}} onRemoveRecent={path=>removeRecentProjects([path])} onDelete={deleteProjectFile} onCancelRead={()=>{projectCancelRequested.current=true;setProjectStatus("正在停止读取…");}} onClose={()=>{setDirectoryRelink(undefined);setShowProjectDialog(false);}} />}
      {showBatchSync && batchTargets && activePhoto && activeDocument && (
        <BatchSyncDialog source={activePhoto} design={activeDesign} templateId={activeTemplate}
          targets={batchTargets} hidden={batchTargets.photos.filter(photo => !visiblePhotoIds.has(photo.id)).length}
          selectedIds={selectedLayerIds} onApply={commitBatch} onClose={() => setShowBatchSync(false)} />
      )}
      {pendingProjectSwitch && <Modal onClose={projectBusy?undefined:()=>setPendingProjectSwitch(undefined)}><section className="compact-dialog" role="dialog" aria-modal="true" aria-labelledby="project-switch-title" aria-busy={projectBusy}><div className="compact-dialog-header"><h2 id="project-switch-title">保存当前工作后切换？</h2></div><div className="compact-dialog-body"><p>当前工作尚未保存到项目文件。{pendingProjectSwitch.kind==="open"?`即将打开“${pendingProjectSwitch.prepared.project.name}”，包含 ${pendingProjectSwitch.prepared.project.session.paths.length} 张照片${pendingProjectSwitch.prepared.failures.length?`，其中 ${pendingProjectSwitch.prepared.failures.length} 张需要重新定位`:""}。`:`即将新建“${pendingProjectSwitch.name}”。`}原图与本机模板库保持不变。</p>{projectStatus&&<p role="status">{projectStatus}</p>}{projectError&&<p role="alert">{projectError}</p>}</div><footer><button className="button secondary" type="button" disabled={projectBusy} onClick={()=>setPendingProjectSwitch(undefined)}>取消切换</button><button className="button secondary" type="button" disabled={projectBusy} onClick={()=>{void performProjectSwitch(pendingProjectSwitch);}}>不保存并切换</button><button className="button primary" type="button" disabled={projectBusy} onClick={()=>{void saveBeforeProjectSwitch();}}>保存后切换</button></footer></section></Modal>}
      {showHistory && <HistoryDialog history={history} photos={photoIndex} onClose={() => setShowHistory(false)}
        onChoose={index => { goToHistory(index, "恢复历史"); setShowHistory(false); }} />}
      {showPhotoIssues && <Suspense fallback={null}><PhotoIssuesDialog sets={scopes} scopeLabel={scopeLabel} documents={documents}
        missing={missingPhotos} savedCheckedPaths={restoredSession.current.checkedPaths}
        resume={reviewCursor} onClose={() => { setShowPhotoIssues(false); setReviewCursor(undefined); }}
        onRelink={path=>{setShowPhotoIssues(false);setReviewCursor(undefined);void selectReplacementPhoto(path);}}
        onLocate={locateIssue} /></Suspense>}
      {pendingTemplate && batchTargets && (
        <BatchTemplateDialog targets={batchTargets} template={pendingTemplate} hidden={hiddenSelectedCount}
          onApply={commitBatch} onClose={() => setPendingTemplate(undefined)} />
      )}
      {interfaceSettings.open && <InterfaceSettingsDialog theme={appearance} settings={interfaceSettings} />}
      {showPersonalProfile && <PersonalProfileDialog openMarks={showPersonalProfile==="marks"} profile={personalProfile.profile} error={personalProfile.error} onSave={personalProfile.save} onReset={personalProfile.reset} onClose={()=>setShowPersonalProfile(false)} />}
      {showCommands && <CommandPalette mode={ui.keymap} actions={commandActions} onClose={()=>setShowCommands(false)}
        onExecute={id=>{ setShowCommands(false); requestAnimationFrame(()=>commandActions[id]?.()); }}/>}
      {showKeyboardHelp && <KeyboardHelp mode={ui.keymap} native={isNative} onClose={() => setShowKeyboardHelp(false)} />}

      {pendingStorageRecovery && <StorageRecoveryDialog recovery={pendingStorageRecovery} saveSession={content => sessionStore.save(content, true)} onClose={() => setPendingStorageRecovery(null)} onRecovered={storageRecovered} />}

      {pendingRelink && <Modal onClose={() => setPendingRelink(null)}><section className="compact-dialog relink-dialog" role="dialog" aria-modal="true" aria-labelledby="relink-title">
        <div className="compact-dialog-header"><div><span>恢复编辑</span><h2 id="relink-title">确认原图的新位置</h2></div><button className="icon-button" type="button" aria-label="关闭" onClick={() => setPendingRelink(null)}><X /></button></div>
        <div className="compact-dialog-body"><img className="relink-preview" src={pendingRelink.photo.thumbnailDataUrl} alt="所选照片预览" /><p>原路径：<span className="relink-path">{pendingRelink.oldPath}</span></p><p>新路径：<span className="relink-path">{pendingRelink.photo.path}</span></p><p>新照片尺寸：{pixelDetail(pendingRelink.photo)}</p>
          {restoredSession.current.dimensionsByPath?.[pendingRelink.oldPath] && <p>原照片尺寸：{pixelDetail(restoredSession.current.dimensionsByPath[pendingRelink.oldPath])}</p>}
          <p>确认这是原来的照片。原排版、裁切、手动文字与勾选状态将保留；如果照片经过裁剪或旋转，请检查裁切区域和水印位置。</p>
        </div><footer><button data-modal-initial className="button secondary" type="button" onClick={() => setPendingRelink(null)}>取消</button><button className="button primary" type="button" onClick={confirmReplacementPhoto}>使用此照片恢复</button></footer>
      </section></Modal>}

      {pendingRemoval && <Modal onClose={() => setPendingRemoval(null)}><section className="compact-dialog" role="dialog" aria-modal="true" aria-labelledby="remove-title"><div className="compact-dialog-header"><div><span>照片批次</span><h2 id="remove-title">移除 {pendingRemoval.ids.length + pendingRemoval.missingPaths.length} 张照片？</h2></div><button className="icon-button" type="button" aria-label="关闭" onClick={() => setPendingRemoval(null)}><X /></button></div><div className="compact-dialog-body"><p>照片只会从当前批次移除，磁盘上的原图不会删除。这些照片在当前批次中的单独调整也会清除。</p>{affectedCollages > 0 && <p>其中的照片用于 {affectedCollages} 份拼图。草稿会保留，导出前需要重新选片。</p>}{pendingHiddenCount > 0 && <p>其中 {pendingHiddenCount} 张照片在当前筛选结果之外。</p>}{!!pendingRemoval.missingPaths.length && <p>包括 {pendingRemoval.missingPaths.length} 张缺失原图的编辑记录；移除后无法通过重新定位找回这些调整。</p>}</div><footer><button className="button secondary" type="button" onClick={() => setPendingRemoval(null)}>取消</button><button className="button primary" type="button" onClick={() => removePhotos(pendingRemoval.ids, pendingRemoval.missingPaths)}>确认移除</button></footer></section></Modal>}

      {showTemplateDialog && <Modal onClose={() => setShowTemplateDialog(false)}><section className="compact-dialog" role="dialog" aria-modal="true" aria-labelledby="template-title"><div className="compact-dialog-header"><div><span>模板库</span><h2 id="template-title">另存为新模板</h2></div><button className="icon-button" type="button" aria-label="关闭" onClick={() => setShowTemplateDialog(false)}><X /></button></div><div className="compact-dialog-body"><label className="field"><span>模板名称</span><input autoFocus className="text-input" maxLength={maxTemplateNameLength} value={templateName} onChange={(event) => setTemplateName(event.currentTarget.value)} onKeyDown={(event) => { if (!event.nativeEvent.isComposing && event.key === "Enter") saveNewTemplate(); }} /></label>{templateName && templateNameError(templateName, templates) && <p role="alert">{templateNameError(templateName, templates)}</p>}<p>保存当前方向的相框、四边区域、水印字段、字体和位置，并使用当前照片更新封面。</p></div><footer><button className="button secondary" type="button" onClick={() => setShowTemplateDialog(false)}>取消</button><button className="button primary" type="button" disabled={!!templateNameError(templateName, templates)} onClick={saveNewTemplate}>保存模板</button></footer></section></Modal>}

      {showPreview && activePhoto && activeDocument && (
        <ResultPreview vim={ui.keymap==="vim"} photo={activePhoto} document={activeDocument} sets={scopes} scopeLabel={scopeLabel}
          initialRange={previewRange} documents={documents} startFullscreen={startPreviewFullscreen}
          onExport={isNative && !exportBlockedReason ? openExport : undefined}
          startAt={previewStart} fromOverview={overview} onEdit={exitPreview}
          onClose={() => exitPreview()} onFullscreenChange={setPreviewFullscreen} />
      )}

      {showExport && (
        <Modal onClose={exportChecking ? undefined : closeExport}>
          <section className="export-dialog" role="dialog" aria-modal="true" aria-labelledby="export-title" aria-busy={exportChecking}
            onKeyDown={event=>{
              if(event.defaultPrevented || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || exportChecking || compressionBusy)return;
              if((event.target as Element).closest("input,textarea,select,[contenteditable=true],[role=combobox],.compression-pane,.select-menu"))return;
              if(event.key!=="PageDown" && event.key!=="PageUp")return;
              event.preventDefault();event.stopPropagation();
              const next=event.key==="PageDown"?proof?.next:proof?.previous;
              if(next)setProofKey(next);
            }}>
            <div className="export-dialog-header"><div><span>{useListOrder ? scopeLabel : deliveryRange === "current" ? "单张导出" : deliveryRange === "selected" ? "已勾选" : "全部照片"}</span><h2 id="export-title">导出 {exportPlan.items.length} 张照片</h2></div><button data-export-close className="icon-button" type="button" aria-label="关闭" disabled={exportChecking} onClick={closeExport}><X /></button></div>
            <div className="export-body" ref={exportBody}>
              <aside className="export-review" aria-label="导出摘要" data-variants={selectedExportPresets.length > 0}>
                <fieldset className="export-destination" disabled={exportChecking}>
                  <Segmented<"current" | ReviewRange> label="导出范围" value={useListOrder ? "filtered" : deliveryRange}
                    options={[{ value: "current", label: reviewPhotoId ? "当前预览" : "当前" }, { value: "selected", label: `已选 ${selectedCount}` },
                      { value: "all", label: `全部 ${photos.length}` },
                      ...(scopes.filtered ? [{ value: "filtered" as const, label: `${scopeLabel} ${scopes.filtered.length}` }] : [])]}
                    onChange={range => {
                      setChangedPaths([]); setExcludedPaths([]); setExportIssues([]);
                      const anchor=range==="current" ? photoIndex.get(deliveryCurrentId) : proof?.photo;
                      setProofKey(anchor?.path || anchor?.id);
                      setReviewExport(range === "filtered" ? range : undefined);
                      if (range !== "filtered") setExportSettings(value => ({ ...value, range }));
                    }} />
                  {!!excludedPaths.length && <p className="export-filter-notice">本次排除 {excludedPaths.length} 张已变更原片。
                    <button type="button" className="restore-field" onClick={() => setExcludedPaths([])}>重新包含</button></p>}
                  {useListOrder && <p className="export-filter-notice">按胶片栏中的顺序导出，保留已有勾选。</p>}
                  {hiddenExportCount > 0 && <p className="export-filter-notice">本次包括筛选结果之外的 {hiddenExportCount} 张照片。</p>}
                  {missingExportCount > 0 && <p className="export-filter-notice export-missing-notice" role="status">本范围有 {missingExportCount} 张原图缺失，本次会跳过。可在胶片栏的「检查」中定位。</p>}
                  <label className="field"><span>输出文件夹</span><button className="directory-picker" type="button" aria-label="选择输出文件夹" aria-describedby={exportDirectoryId} title={exportSettings.directory || undefined} onClick={() => void selectOutputDirectory()}><FolderOpen /><OutputPath id={exportDirectoryId} path={exportSettings.directory} placeholder="选择本地文件夹" /></button></label>
                </fieldset>
                <DeliveryProof proof={proof} onNavigate={setProofKey} issues={exportPlan.issues}/>
                {!!visibleExportIssues.length && <div className="export-issues" role="alert" tabIndex={-1}><strong><WarningCircle /> 请先处理</strong>{changedPhoto ? <div className="source-actions">
                  <button className="button secondary" type="button" disabled={exportChecking} onClick={() => setReviewPhoto(changedPhoto)}>核对原片</button>
                  {exportPlan.items.length > changedPaths.length && <button className="button secondary" type="button" disabled={exportChecking} onClick={() => {
                    setExcludedPaths(paths => [...paths, ...changedPaths]); setChangedPaths([]); setExportIssues([]);
                  }}>本次排除 {changedPaths.length} 张</button>}
                </div> : <button className="restore-field" type="button" disabled={exportChecking} onClick={editExportIssue}>返回修改设置</button>}{visibleExportIssues.map((issue, index) => <small key={`${issue.field}-${index}`}>{issue.message}</small>)}</div>}
              </aside>
              <fieldset className="export-main" disabled={exportChecking}>
                <div className="export-settings-tabs" data-multiple={!!selectedExportPresets.length} role="tablist" aria-label="导出设置" onKeyDown={event => {
                  if (selectedExportPresets.length) return;
                  const next = event.key === "Home" ? "image" : event.key === "End" ? "naming" : event.key === "ArrowLeft" || event.key === "ArrowRight" ? exportTab === "image" ? "naming" : "image" : null;
                  if (next) { event.preventDefault(); event.stopPropagation(); chooseExportTab(next); event.currentTarget.querySelector<HTMLElement>(`#export-tab-${next}`)?.focus({preventScroll:true}); }
                }}>
                  <button id="export-tab-image" type="button" role="tab" aria-selected={exportTab === "image"} aria-controls="export-panel-image" tabIndex={exportTab === "image" ? 0 : -1} onClick={() => chooseExportTab("image")}>图像设置</button>
                  <button id="export-tab-naming" type="button" disabled={!!selectedExportPresets.length} role="tab" aria-selected={exportTab === "naming"} aria-controls="export-panel-naming" tabIndex={exportTab === "naming" ? 0 : -1} onClick={() => chooseExportTab("naming")}>命名与隐私</button>
                </div>
                <div className="export-preset-area" hidden={exportTab !== "image" && !selectedExportPresets.length}>
                <ExportPresetControls library={exportPresets} settings={exportSettings} onSettings={setExportSettings} selected={selectedExportPresets} onSelected={ids => {
                  setSelectedExportPresets(ids);
                  if (!ids.includes(previewPresetId)) setPreviewPresetId(ids[0] ?? "");
                }} />
                </div>
                {!!selectedExportPresets.length && <ProofVariant jobs={exportBatchPlan.jobs} index={previewIndex}
                  count={deliveryCount} onVariant={index => setPreviewPresetId(selectedExportPresets[index])}>
                  {proof && renderCompressionPreview(proof.previewJob, exportPlan.issues)}
                </ProofVariant>}
                <div className="export-current-settings" hidden={selectedExportPresets.length>0}>
                <section className="export-section" id="export-panel-image" role="tabpanel" aria-labelledby="export-tab-image" hidden={exportTab !== "image"}>
                  <div className="export-grid">
                    <label className="field"><span>格式</span><SelectControl aria-label="格式" value={exportSettings.format} onChange={(event) => { const format = event.currentTarget.value as "jpeg" | "png"; setExportSettings((value) => ({ ...value, format, ...(format==="png"?{targetKb:undefined}:{}) })); }}><option value="jpeg">JPEG</option><option value="png">PNG</option></SelectControl></label>
                    <label className="field"><span>成品尺寸</span><SelectControl aria-label="成品尺寸" value={exportSettings.size} onChange={(event) => { const size = event.currentTarget.value as ExportSettings["size"]; setExportSettings((value) => ({ ...value, size, ...(size==="exact"?{width:value.width??2400,height:value.height??3000}:{}) })); }}><option value="original">保持主照片像素</option><option value="long-edge">指定成品长边</option><option value="exact">精确宽高像素</option></SelectControl></label>
                  </div>
                  {exportSettings.size==='exact'&&<><div className="field-grid">{(['width','height'] as const).map(key=><label className="field" key={key}><span>成品{key==='width'?'宽':'高'}度像素</span><NumberField className="text-input" min="16" max="30000" step="1" aria-label={key==='width'?'精确成品宽度':'精确成品高度'} value={exportSettings[key]??(key==='width'?2400:3000)} onValue={value => setExportSettings(current => ({ ...current, [key]: value }))}/></label>)}</div><p className="field-hint">增加留白适配宽高，不拉伸照片；精确尺寸允许放大小图。水印规则按成品画布重新排版。</p></>}
                  {exportSettings.size === "long-edge" && <label className={`field ${exportPlan.issues.some((issue) => issue.field === "longEdge") ? "field-error" : ""}`}><span>成品长边像素</span><NumberField className="text-input" min="800" max="30000" step="1" value={exportSettings.longEdge} aria-invalid={exportPlan.issues.some((issue) => issue.field === "longEdge")} onValue={longEdge => setExportSettings(value => ({ ...value, longEdge }))} />{exportPlan.issues.filter((issue) => issue.field === "longEdge").map((issue) => <small className="field-message" key={issue.message}>{issue.message}</small>)}</label>}
                  {exportSettings.size === "long-edge" && <label className="check-field"><input type="checkbox" checked={exportSettings.noUpscale} onChange={event => { const noUpscale = event.currentTarget.checked; setExportSettings(value => ({ ...value, noUpscale })); }} /><span><strong>不放大小图</strong><small>主照片保持原像素或缩小，含边框的成品不超过指定长边</small></span></label>}
                  {exportSettings.format === "jpeg" ? (
                    <><SliderRow label="JPEG 质量" value={exportSettings.quality} min={1} max={100} onChange={(quality) => setExportSettings((value) => ({ ...value, quality }))} />
                    <details className="export-compression" open={exportSettings.targetKb!==undefined || undefined}><summary>文件大小与压缩预览{exportSettings.targetKb!==undefined ? ` · 上限 ${exportSettings.targetKb} KiB` : ""}</summary><div>
                    <label className="check-field"><input type="checkbox" aria-label="限制 JPEG 文件大小" checked={exportSettings.targetKb!==undefined} onChange={event=>{const checked=event.currentTarget.checked;setExportSettings(value=>({...value,targetKb:checked?500:undefined,minQuality:value.minQuality??Math.min(40,value.quality)}));}}/><span>限制 JPEG 文件大小</span></label>
                    {exportSettings.targetKb!==undefined&&<div className="export-grid"><label className="field"><span>目标大小 · KiB</span><NumberField className="text-input" min="16" max="100000" step="1" aria-label="JPEG 目标大小" value={exportSettings.targetKb} onValue={targetKb => setExportSettings(value => ({ ...value, targetKb }))}/></label><label className="field"><span>最低允许质量</span><NumberField className="text-input" min="1" max={exportSettings.quality} step="1" aria-label="JPEG 最低质量" value={exportSettings.minQuality??40} onValue={minQuality => setExportSettings(value => ({ ...value, minQuality }))}/></label></div>}
                    {!selectedExportPresets.length && proof && renderCompressionPreview(proof.previewJob, exportPlan.issues)}
                    </div></details></>
                  ) : (
                    <Segmented label="PNG 压缩" value={exportSettings.pngCompression} options={[{ value: "fast", label: "快速" }, { value: "standard", label: "标准" }, { value: "small", label: "更小" }]} onChange={(pngCompression) => setExportSettings((value) => ({ ...value, pngCompression }))} />
                  )}
                </section>
                <div id="export-panel-naming" role="tabpanel" aria-labelledby="export-tab-naming" hidden={exportTab !== "naming"}>
                <section className="export-section">
                  <h3>文件命名</h3>
                  <label className="check-field"><input type="checkbox" checked={exportSettings.suffixMode === "template"} onChange={event => { const suffixMode = event.currentTarget.checked ? "template" : "custom"; setExportSettings(value => ({ ...value, suffixMode })); }} /><span>使用相框名称</span></label>
                  <div className="export-grid">
                    <label className={`field ${exportPlan.issues.some((issue) => issue.field === "suffix") ? "field-error" : ""}`}>
                      <span>文件名后缀</span>
                      <input className="text-input" aria-label="文件名后缀" readOnly={exportSettings.suffixMode === "template"} value={exportSettings.suffixMode === "template" ? exportPlan.items[0]?.outputSuffix ?? "-相框" : exportSettings.suffix} aria-invalid={exportPlan.issues.some((issue) => issue.field === "suffix")} onChange={event => { const suffix = event.currentTarget.value; setExportSettings(value => ({ ...value, suffix })); }} />
                      <small className="field-hint">{exportSettings.suffixMode === "template" ? "按每张照片的模板命名；保留字符替换为下划线，过长名称自动截短" : "可留空；不能含 /、\\ 或系统保留字符"}</small>
                      {exportPlan.issues.filter((issue) => issue.field === "suffix").map((issue) => <small className="field-message" key={issue.message}>{issue.message}</small>)}
                    </label>
                    <label className="field"><span>重名处理</span><SelectControl aria-label="重名处理" value={exportSettings.collision} onChange={(event) => { const collision = event.currentTarget.value as ExportSettings["collision"]; setExportSettings((value) => ({ ...value, collision })); }}><option value="number">自动编号</option><option value="skip">跳过</option></SelectControl></label>
                  </div>
                </section>
                <section className="export-section">
                  <h3>隐私与元数据</h3>
                  <label className="field"><span>元数据</span><SelectControl aria-label="元数据" value={exportSettings.metadata} onChange={(event) => { const metadata = event.currentTarget.value as ExportSettings["metadata"]; setExportSettings((value) => ({ ...value, metadata })); }}><option value="none">不保留</option><option value="basic">保留基础拍摄信息</option><option value="supported">尽可能保留受支持信息</option></SelectControl></label>
                  <label className={`check-field ${exportSettings.metadata === "none" ? "disabled" : ""}`}><input type="checkbox" checked={exportSettings.includeGps} disabled={exportSettings.metadata === "none"} onChange={(event) => { const includeGps = event.currentTarget.checked; setExportSettings((value) => ({ ...value, includeGps })); }} /><span><strong>保留 GPS 位置</strong><small>默认关闭，避免在分享照片时暴露拍摄地点</small></span></label>
                </section>
                </div>
                </div>
              </fieldset>
            </div>
            <div className="export-dialog-footer"><span role="status">{exportPlan.items.length} 张照片 · <strong>{deliveryCount} 份成品</strong> · 保留原文件</span><div><button className="button secondary" type="button" disabled={exportChecking} onClick={closeExport}>取消</button><button className="button primary" type="button" disabled={exportChecking || compressionBusy || (!!exportSettings.directory.trim() && exportBatchPlan.issues.length > 0)} onClick={() => void (exportSettings.directory.trim()?startExport():selectOutputDirectory())}>{compressionBusy?"正在生成压缩预览…":exportChecking ? "正在预检…" : !exportSettings.directory.trim() ? "选择输出目录" : isNative ? "预检并开始导出" : "保存设置"}</button></div></div>
          </section>
        </Modal>
      )}

      {reviewPhoto && <SourceReview photo={reviewPhoto} onAccept={acceptOriginal} onClose={() => setReviewPhoto(undefined)} />}
      {exportRunning && exportProgress && (
        <Modal>
          <section className="progress-dialog" role="dialog" aria-modal="true" aria-labelledby="progress-title" aria-live="polite">
            <div className="progress-dialog-header"><span>{exportProgress.total === 1 ? "单项导出" : "批量导出"}</span><h2 id="progress-title">正在生成成品</h2></div>
            <div className="progress-body">
              <div className="progress-count"><strong>{exportProgress.current} / {exportProgress.total}</strong><span title={exportProgress.fileName}>{exportProgress.fileName}</span></div>
              <div className="progress-stage">{exportStageLabels[exportProgress.stage]} · <ExportElapsed startedAt={exportStartedAt} /></div>
              <progress aria-label="已处理照片" max={exportProgress.total || 1} value={exportProgress.completed} />
              <div className="progress-stats"><span>成功 {exportProgress.succeeded}</span><span>失败 {exportProgress.failed}</span><span>跳过 {exportProgress.skipped}</span></div>
              <p>按所选顺序处理。取消会停止后续任务，已生成的文件会保留。</p>
            </div>
            <div className="dialog-footer"><button className="button secondary" type="button" disabled={exportCancelling} onClick={() => void cancelExport()}>{exportCancelling ? "正在取消…" : "取消后续任务"}</button></div>
          </section>
        </Modal>
      )}

      {showCrop && activePhoto && <Suspense fallback={<CropLoading photo={activePhoto} onCancel={() => setShowCrop(false)} />}><CropEditor photo={activePhoto} onApply={applyCrop} onCancel={() => setShowCrop(false)} /></Suspense>}

      {closeSaving && !closeDialog && (
        <Modal className="modal-backdrop close-checking">
          <span role="status">正在核对工作记录…</span>
        </Modal>
      )}
      {closeDialog && <CloseDialog kind={closeDialog} busy={closeSaving} waiting={closeAfterWork} exporting={exportRunning} canSave={!sessionWriteBlocked.current} error={closeError || projectError} onCancel={() => { setCloseAfterWork(false); setCloseDialog(undefined); setCloseError(""); }} onDiscard={() => { void finishWindowClose(false); }} onSave={() => { void finishWindowClose(true); }} onWait={stop => { setCloseAfterWork(true); if (stop) void cancelExport(); }} />}

      {!closeDialog && !exportRunning && exportResult && (
        <Modal onClose={exportChecking ? undefined : () => setExportResult(null)}>
          <section className="result-dialog" role="dialog" aria-modal="true" aria-labelledby="result-title">
            <div className="result-dialog-header"><div><span>{exportResult.cancelled ? "任务已取消" : exportResult.total === 1 ? "单项导出" : "批量导出"}</span><h2 id="result-title">{exportResult.cancelled ? "已停止后续导出" : exportResult.failed ? "导出完成，部分照片需要处理" : "导出完成"}</h2></div><button className="icon-button" type="button" aria-label="关闭" disabled={exportChecking} onClick={() => setExportResult(null)}><X /></button></div>
            <div className="result-body">
              <p className="export-elapsed">处理用时 {formatElapsed(exportResult.elapsedMs)}</p>
              {exportResult.outputDirectory && <p className="delivery-location" title={exportResult.outputDirectory}>
                <FolderOpen aria-hidden /><OutputPath path={exportResult.outputDirectory} placeholder="" />
              </p>}
              {exportResult.cancelled && <p>未处理 {Math.max(0, exportResult.total - exportResult.succeeded - exportResult.failed - exportResult.skipped)} 张；已经完成的文件已保留。</p>}
              <div className="result-stats"><div><strong>{exportResult.succeeded}</strong><span>成功</span></div><div><strong>{exportResult.failed}</strong><span>失败</span></div><div><strong>{exportResult.skipped}</strong><span>跳过</span></div></div>
              {!!exportIssues.length && <div className="export-issues" role="alert"><strong>失败项预检未通过</strong>{exportIssues.map(({message}, index) => <small key={index}>{message}</small>)}</div>}
              {!!exportResult.failures.length && <details className="result-list" open><summary><WarningCircle /> 失败项目 · {exportResult.failures.length} 项</summary>{exportResult.failures.map((failure, index) => <div key={`${failure.path}-${index}`}><span title={failure.path || failure.fileName}>{failure.fileName}</span><small>{failure.reason}</small>{failure.path && <small className="result-source-path"><span>原图：</span><code>{failure.path}</code></small>}</div>)}</details>}
              <ExportWarnings warnings={exportResult.warnings} />
            </div>
            <div className="dialog-footer">
              <button className="button secondary" type="button" disabled={exportChecking} onClick={() => setExportResult(null)}>关闭</button>
              {!!exportResult.failures.some((failure) => failure.path) && <button className="button secondary" type="button" disabled={exportChecking} onClick={() => void startExport(new Set(exportResult.failures.map(failure => failure.path).filter(Boolean)))}>{exportChecking ? "正在预检失败项…" : "重试失败项"}</button>}
              <button className="button primary" type="button" onClick={() => { void invoke("open_export_directory", { path: exportResult.outputDirectory }).catch((error) => setMessage(`无法打开输出文件夹：${String(error)}`)); }}><FolderSimple /> 打开输出文件夹</button>
            </div>
          </section>
        </Modal>
      )}
    </div></PersonalProfileContext.Provider>
  );
}

export default App;
