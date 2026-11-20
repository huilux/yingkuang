import appIcon from "../src-tauri/icons/128x128.png";
import { PhotoIssuesDialog } from "./PhotoIssuesDialog";
import { ColorControl } from "./ColorControl";
import { ExportLayoutPreview } from "./ExportLayoutPreview";
import { sameLayoutValue } from "./template-layout";
import { ContactSheetDialog } from "./ContactSheetDialog";
import { buildContactSheetJobs, contactSheetDocument, type ContactSheetLayout } from "./contact-sheet";
import { CompressionPreview, type CompressionPreviewResult } from "./CompressionPreview";
import { PhotoFilterFields } from "./PhotoFilters";
import { matchRelocationPaths, projectDependencies, resolveProjectLocations, validateRelocationDimensions } from "./project-migration";
import { freezeExportText } from "./browser-export-text";
import { BatchSyncDialog } from "./BatchSyncDialog";
import { synchronizeDocument, type BatchSyncOptions } from "./batch-sync";
import { InterfaceSettingsButton, InterfaceSettingsDialog, useInterfaceSettings } from "./InterfaceSettings";
import { EditHistory, type HistoryEntry } from "./edit-history";
import { captureWorkspaceSnapshot } from "./workspace-snapshot";
import { CloseDialog } from "./CloseDialog";
import { closeProtectedWindow, useWindowClose } from "./use-window-close";
import { ThemeControl } from "./ThemeControl";
import { PersonalProfileDialog } from "./PersonalProfileDialog";
import { PersonalProfileContext, usePersonalProfile } from "./use-personal-profile";
import { profileFields } from "./personal-profile";
import { CropLoading } from "./CropLoading";
import { WindowChrome } from "./WindowChrome";
import { SelectControl } from "./SelectControl";
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import { createPhotoProject, parsePhotoProject, projectDigest, projectFilePath, readRecentProjects, recentProjectsKey, type PhotoProject } from "./project-files";
import { ProjectDialog } from "./ProjectDialog";
import { inspectPhotoPaths, type InspectReport } from "./photo-inspection";
import { PhotoList } from "./PhotoList";
import { PhotoFilmstrip } from "./PhotoFilmstrip";
import { WatermarkLayers } from "./WatermarkLayers";
import { createProfiledPhotos } from "./profiled-photos";
import { KeyboardHelp } from "./KeyboardHelp";
import { importDirectoryKey, readImportDirectory, selectedImportDirectory } from "./import-location";
import { usePhotoDrop } from "./use-photo-drop";
import { cropPixels } from "./photo-crop";
import {
  ArrowCounterClockwise,
  ArrowClockwise,
  CaretLeft,
  CaretUp,
  Check,
  Copy,
  DownloadSimple,
  Eye,
  FloppyDisk,
  FolderSimple,
  FolderOpen,
  FrameCorners,
  ImageSquare,
  Keyboard,
  Plus,
  Stack,
  SquaresFour,
  Trash,
  TextT,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { EditorWorkspace } from "./EditorWorkspace";
import { migrateSessionTemplateReferences, parseSession, relocateSessionPaths, type ProjectInfo, type SessionSnapshot } from "./session-storage";
import {appendTemplateReferenceMigration,templateReferenceEpoch} from "./template-references";
import { Modal } from "./Modal";
import { ResultPreview } from "./ResultPreview";
import { emptyPhotoFilter, filterPhotos, photoFilterActive, selectPhotoRange, selectVisiblePhotos, type PhotoFilter } from "./photo-filter";
import { ExportElapsed } from "./ExportElapsed";
import { StorageRecoveryDialog, type StorageRecovery } from "./StorageRecoveryDialog";
import { TemplateManager } from "./TemplateManager";
import { TemplatePreview, TemplatePreviewRetry, TemplatePreviewScope } from "./TemplatePreview";
import { builtInDefaultTemplateId, type BuiltInTemplateCatalog } from "./builtin-template-catalog";
import {useTemplateUpdates} from "./use-template-updates";
import type { EditorCanvasHandle } from "./EditorCanvas";
import { LayerInspector } from "./LayerInspector";
import { SliderRow, Segmented } from "./EditorControls";
import { moveSelection, type AlignReference, type ArrangeAction, type LayerPatch } from "./selection-model";
import { groupLayers, groupMembers, pruneLayerGroups, selectGroupedLayer, selectedGroup, selectionLocked, ungroupLayers } from "./layer-groups";
import { commitArrangement, hasLayoutRules, pruneLayoutRules, releaseLayoutRules } from "./document-layout";
import { reorientBrowserTemplateDocument, resolveBrowserLayout, setBrowserDistributionRange, useDocumentLayouts } from "./browser-layout";
import { ensureFontsLoaded, fontSnapshot, subscribeFonts } from "./font-library";
import { isVisible } from "./canvas-camera";
import { retainBrowserPhoto, releaseBrowserPhoto, releaseBrowserPhotos } from "./use-editor-photo";
import {
  builtInTemplates,
  calculateGeometry,
  cloneDocument,
  createDefaultDocument,
  nextLayer,
  photoOrientation,
} from "./editor-model";
import { maxTemplateNameLength, templateNameError, copyTemplateName, defaultTemplateKey, documentFromTemplate, importTemplates, readDefaultTemplateId, readTemplateLibrary, rebaseTemplateLibrary, serializeUserTemplates, templatesKey, type ImportDecision } from "./template-library";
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
  PhotoAsset,
  PhotoCrop,
  RegionId,
  TemplateRecord,
  WatermarkLayer,
} from "./types";
import "./App.css";

const CropEditor = lazy(() => import("./CropEditor"));

const isNative = "__TAURI_INTERNALS__" in window;
const sessionKey = "yingkuang-session-v2";
const emptyExportBatch: ReturnType<typeof buildPresetBatch> = {jobs:[],jobIssues:[],issues:[],plan:{items:[],issues:[],sampleFileName:"",sampleDimensions:"",estimatedPixels:0}};
// GTK file filters use case-sensitive globs; camera extensions often arrive uppercase.
const imageExtensions = ["jpg", "jpeg", "png"].flatMap(extension =>
  Array.from({ length: 2 ** extension.length }, (_, mask) =>
    [...extension].map((letter, index) => mask & (1 << index) ? letter.toUpperCase() : letter).join("")));


const demoPhoto: PhotoAsset = {
  id: "demo-pana9448",
  path: "",
  fileName: "PANA9448.JPG",
  width: 6000,
  height: 4000,
  megapixels: 24,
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
type InspectorTab = "frame" | "watermark";
type LibraryTab = "template" | "elements";
type Orientation = "landscape" | "portrait";
type PreparedProject = {project:PhotoProject;path:string;photos:PhotoAsset[];failures:InspectReport["failures"]};
type ProjectSwitch = {kind:"open";prepared:PreparedProject} | {kind:"new";name:string};

const regionLabels: Record<Exclude<RegionId, "canvas">, string> = {
  top: "上",
  bottom: "下",
  left: "左",
  right: "右",
};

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
  return `${crop.width} × ${crop.height}${photo.crop ? " · 已调整" : ""}`;
}

function initialDocuments() {
  return isNative ? {} : { [demoPhoto.id]: createDefaultDocument() };
}

function App() {
  const exportDirectoryId = useId();
  const exportBody = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const transactionStart = useRef<HistoryEntry | null>(null);
  const currentDocument = useRef<EditorDocument | undefined>(undefined);
  const [history] = useState(() => new EditHistory<HistoryEntry>());
  const [historyRevision, setHistoryRevision] = useState(0);
  const personalProfile = usePersonalProfile();
  const interfaceSettings = useInterfaceSettings();
  const ui = interfaceSettings.value;
  const [libraryCollapsed, setLibraryCollapsed] = useState(false);
  const interfaceStyle = {"--ui-text-scale":ui.textScale,"--library-width":ui.libraryWidth===240?undefined:`${ui.libraryWidth}px`,"--inspector-width":ui.inspectorWidth===332?undefined:`${ui.inspectorWidth}px`,"--library-column":!ui.libraryVisible?"0px":libraryCollapsed?"44px":undefined,"--inspector-column":ui.inspectorVisible?undefined:"0px"} as CSSProperties;
  const profile = useMemo(() => profileFields(personalProfile.profile), [personalProfile.profile]);
  const [sourcePhotos, setPhotos] = useState<PhotoAsset[]>(isNative ? [] : [demoPhoto]);
  const [withProfile]=useState(createProfiledPhotos);
  const photos = useMemo(() => withProfile(sourcePhotos,profile), [sourcePhotos,profile,withProfile]);
  const [showPersonalProfile,setShowPersonalProfile] = useState(false);
  const selectionAnchor=useRef<string|undefined>(undefined);
  const [photoFilter, setPhotoFilter] = useState<PhotoFilter>(emptyPhotoFilter);
  const [activeId, setActiveId] = useState(isNative ? "" : demoPhoto.id);
  const [checkedIds, setCheckedIds] = useState<string[]>(isNative ? [] : [demoPhoto.id]);
  const [rawDocuments, setDocuments] = useState<Record<string, EditorDocument>>(initialDocuments);
  const documents = useDocumentLayouts(rawDocuments, photos);
  const [initialLibrary] = useState(readTemplateLibrary);
  const templateWriteBlocked = useRef(!initialLibrary.canPersist);
  const [templates, setTemplates] = useState<TemplateRecord[]>(initialLibrary.templates);
  const [officialCatalog,setOfficialCatalog] = useState(initialLibrary.catalog);
  const [overrideBases,setOverrideBases] = useState(initialLibrary.overrideBases);
  const [defaultTemplateId, setDefaultTemplateId] = useState(() => readDefaultTemplateId(initialLibrary.templates,initialLibrary.catalog,initialLibrary.referenceMap));
  const templateReferences=useRef(initialLibrary.referenceMigrations);
  const defaultTemplateRef=useRef(defaultTemplateId);defaultTemplateRef.current=defaultTemplateId;
  const templatesRef=useRef(templates);templatesRef.current=templates;
  const [templateByPhoto, setTemplateByPhoto] = useState<Record<string, string>>(isNative ? {} : { [demoPhoto.id]: builtInDefaultTemplateId() });
  const [projectInfo,setProjectInfo] = useState<ProjectInfo>();
  const [projectDirty,setProjectDirty] = useState(false);
  const [closeDialog, setCloseDialog] = useState<"dirty" | "busy" | "recovery">();
  const [closeSaving, setCloseSaving] = useState(false);
  const [closeAfterWork, setCloseAfterWork] = useState(false);
  const [closeError, setCloseError] = useState("");
  const closeOperation = useRef(false);
  const sessionPersistError = useRef("");
  const [showProjectDialog,setShowProjectDialog] = useState(false);
  const [projectBusy,setProjectBusy] = useState(false);
  const [projectReading,setProjectReading] = useState(false);
  const [workspaceEpoch,setWorkspaceEpoch] = useState(0);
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
  const [loadState, setLoadState] = useState<LoadState>("idle");
  const [message, setMessage] = useState("");
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("frame");
  const [libraryTab, setLibraryTab] = useState<LibraryTab>("template");
  const [showTemplateDialog, setShowTemplateDialog] = useState(false);
  const [pendingTemplate, setPendingTemplate] = useState<TemplateRecord>();
  const [showTemplateManager, setShowTemplateManager] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [showExport, setShowExport] = useState(false);
  const [exportTab, setExportTab] = useState<"image" | "naming">("image");
  const [showCrop, setShowCrop] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [showKeyboardHelp, setShowKeyboardHelp] = useState(false);
  const [startPreviewFullscreen, setStartPreviewFullscreen] = useState(false);
  const [previewFullscreen, setPreviewFullscreen] = useState(false);
  const appShell = useRef<HTMLDivElement>(null);
  const [pendingRemoval, setPendingRemoval] = useState<{ ids: string[]; missingPaths: string[] } | null>(null);
  const [exportSettings, setExportSettings] = useState(defaultExport);
  const exportPresets = useExportPresets();
  const [selectedExportPresets,setSelectedExportPresets] = useState<string[]>([]);
  const [exportRunning, setExportRunning] = useState(false);
  const [exportStartedAt, setExportStartedAt] = useState(0);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [showContactSheet,setShowContactSheet]=useState(false);
  const [compressionBusy,setCompressionBusy]=useState(false);
  const [exportResult, setExportResult] = useState<ExportSummary | null>(null);
  const [exportIssues, setExportIssues] = useState<ExportIssue[]>([]);
  const [exportChecking, setExportChecking] = useState(false);
  const [exportCancelling, setExportCancelling] = useState(false);
  const [sessionReady, setSessionReady] = useState(!isNative);
  const importBusy = useRef(false);
  const importCancelRequested = useRef(false);
  const [importing, setImporting] = useState(false);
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
    const nextDefault=result.idMap[defaultTemplateId]??defaultTemplateId;
    // Persist the baseline and edits as one snapshot before changing the UI.
    localStorage.setItem(templatesKey,serializeUserTemplates(result.templates,catalog,result.overrideBases,nextDefault,references));
    templateReferences.current=references;
    defaultTemplateRef.current=nextDefault;templatesRef.current=result.templates;
    setTemplates(result.templates);setOfficialCatalog(catalog);setOverrideBases(result.overrideBases);
    if(nextDefault!==defaultTemplateId)setDefaultTemplateId(nextDefault);
    if(Object.keys(result.idMap).length) {
      restoredSession.current=migrateSessionTemplateReferences(restoredSession.current,references);
      setTemplateByPhoto(current=>Object.fromEntries(Object.entries(current).map(([id,template])=>[id,result.idMap[template]??template])));
      history.updateEntries(entry => { for(const [id,template] of Object.entries(entry.templates)) if(template && result.idMap[template])entry.templates[id]=result.idMap[template]; });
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

  const activePhoto = photos.find((photo) => photo.id === activeId) ?? photos[0];
  const activeDocument = activeId ? documents[activeId] : undefined;
  const activeTemplate = templateByPhoto[activeId] ?? defaultTemplateId;
  currentDocument.current = activeDocument;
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
  const visiblePhotoIds = new Set(visiblePhotos.map(photo => photo.id));
  const visiblePhotoPaths = new Set(visiblePhotos.map(photo => photo.path));
  const filtersActive = photoFilterActive(photoFilter);
  useEffect(()=>{selectionAnchor.current=undefined;},[photoFilter]);
  const visibleSelectedCount = visiblePhotos.filter(photo => checkedSet.has(photo.id)).length;
  const hiddenSelectedCount = selectedCount - visibleSelectedCount;
  const pendingHiddenCount = pendingRemoval?.ids.filter(id => !visiblePhotoIds.has(id)).length ?? 0;
  const canUndo = history.canUndo && historyRevision >= 0;
  const canRedo = history.canRedo && historyRevision >= 0;

  useEffect(() => {
    if (templateWriteBlocked.current) { storageError("templates", initialLibrary.issue); return; }
    try { localStorage.setItem(templatesKey, serializeUserTemplates(templates,officialCatalog,overrideBases,defaultTemplateId,templateReferences.current)); storageError("templates", ""); }
    catch (error) { storageError("templates", `模板库暂未保存，请先导出备份：${String(error)}`); }
  }, [templates,officialCatalog,overrideBases,defaultTemplateId]);

  useEffect(() => {
    try { localStorage.setItem(defaultTemplateKey, defaultTemplateId); storageError("defaultTemplate", ""); }
    catch { storageError("defaultTemplate", "默认模板未能保存，下次启动可能恢复旧设置。"); }
  }, [defaultTemplateId]);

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
        const saved = migrateSessionTemplateReferences(parseSession(localStorage.getItem(sessionKey)),templateReferences.current);
        restoredSession.current = saved;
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
    return captureWorkspaceSnapshot({photos,checkedIds,documents,activeId,activePath:activePhoto?.path ?? "",
      activeDocument:currentDocument.current,saved:restoredSession.current,missingPhotos,templateByPhoto,
      exportSettings,referenceEpoch:templateReferenceEpoch(templateReferences.current),projectInfo});
  }

  function flushSessionSave() {
    clearTimeout(sessionSaveTimer.current);
    const persist = pendingSessionSave.current;
    pendingSessionSave.current = null;
    persist?.();
  }

  useEffect(() => {
    if (!isNative || !sessionReady || loadState === "loading" || sessionWriteBlocked.current) return;
    pendingSessionSave.current = () => {
      const snapshot = captureSession();
      const epoch = ++sessionSaveEpoch.current;
      clearTimeout(sessionDigestTimer.current);
      if (projectInfo?.savedDigest) sessionDigestTimer.current = setTimeout(() => {
        void projectDigest(snapshot).then(digest => {
          if (epoch === sessionSaveEpoch.current) setProjectDirty(digest !== projectInfo.savedDigest);
        }).catch(() => { if (epoch === sessionSaveEpoch.current) setProjectDirty(true); });
      }, 300);
      else setProjectDirty(snapshot.paths.length > 0);
      try { localStorage.setItem(sessionKey, JSON.stringify(snapshot)); restoredSession.current = snapshot; sessionPersistError.current = ""; storageError("session", ""); }
      catch { sessionPersistError.current = "当前工作尚未自动保存，请检查可用存储空间；原有记录仍保留。"; storageError("session", sessionPersistError.current); }
    };
    // Slider frames only update the active document. Serialize once at gesture
    // completion (or after input has been idle), rather than once per frame.
    if (transactionStart.current) {
      clearTimeout(sessionSaveTimer.current);
      sessionSaveTimer.current = setTimeout(flushSessionSave, 400);
    } else flushSessionSave();
    return () => clearTimeout(sessionSaveTimer.current);
  }, [activePhoto?.path, checkedIds, documents, exportSettings, photos, sessionReady, loadState, templateByPhoto, missingPhotos,projectInfo]);

  useEffect(() => () => {
    flushSessionSave();
    clearTimeout(sessionDigestTimer.current);
    sessionSaveEpoch.current++;
  }, []);

  function retryDefaultTemplateSave() {
    try { localStorage.setItem(defaultTemplateKey, defaultTemplateId); storageError("defaultTemplate", ""); }
    catch { storageError("defaultTemplate", "默认模板仍未能保存，请检查可用存储空间后重试。"); }
  }

  function beginStorageRecovery(scope: "session" | "templates") {
    if (!sessionReady || loadState === "loading") return;
    try {
      const key = scope === "session" ? sessionKey : templatesKey;
      const keys = scope === "session" ? [key] : [key, "yingkuang-templates-v2", "yingkuang-templates-v1"];
      const currentContent = scope === "session" ? JSON.stringify(captureSession()) : serializeUserTemplates(templates,officialCatalog,overrideBases,defaultTemplateId,templateReferences.current);
      if (scope === "session") parseSession(currentContent);
      setPendingStorageRecovery({ scope, key, label: scope === "session" ? "工作记录" : "模板库",
        description: scope === "session" ? `当前批次有 ${photos.length} 张可用照片和 ${missingPhotos.length} 条缺失记录。` : `当前可读取 ${templates.length} 个模板。`,
        originalRecords: Object.fromEntries(keys.map(key => [key, localStorage.getItem(key)])), currentContent });
    } catch (error) { storageError(scope, `无法准备恢复备份，原记录仍保留：${String(error)}`); }
  }

  function storageRecovered(recovery: StorageRecovery) {
    if (recovery.scope === "session") {
      sessionWriteBlocked.current = false;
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
    const nextDocuments={...documents},nextTemplates={...templateByPhoto};
    for(const photo of additions){
      const templateId=saved.templateIdsByPath?.[photo.path]??defaultTemplateId;
      const template=templates.find(template=>template.id===templateId)??templates[0];
      nextDocuments[photo.id]=cloneDocument(saved.documentsByPath?.[photo.path]??(template?documentFromTemplate(template,photo):createDefaultDocument()));
      nextTemplates[photo.id]=templateId;
    }
    commitTransaction();clearHistory();restoredSession.current=saved;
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
      const project=createPhotoProject(captureSession(),name,projectInfo?.id);
      setProjectStatus("正在复制原图，请保持窗口开启…");
      const path=await invoke<string>("write_portable_project",{directory,content:JSON.stringify(project)});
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
      const photo = photos.find(photo => photo.id === id);
      const document = id === activeId ? currentDocument.current : documents[id];
      if (!photo || !document) continue;
      entry.documents[id] = cloneDocument(document);
      entry.overrides[id] = structuredClone(photo.overrides);
      entry.templates[id] = templateByPhoto[id];
      entry.crops[id] = structuredClone(photo.crop);
    }
    return entry;
  }

  function pushHistory(entry: HistoryEntry) {
    if (!Object.keys(entry.documents).length) return;
    history.record(entry);
    setHistoryRevision(value => value + 1);
  }

  function restoreHistory(entry: HistoryEntry) {
    if (entry.documents[activeId]) currentDocument.current = cloneDocument(entry.documents[activeId]);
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
    if (record) pushHistory(captureHistory([activeId]));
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
    if (JSON.stringify(before) !== JSON.stringify(captureHistory(Object.keys(before.documents)))) pushHistory(before);
    transactionStart.current = null;
    flushSessionSave();
  }

  function undo() {
    const previous = history.undo(entry => captureHistory(Object.keys(entry.documents)));
    if (!previous) return;
    restoreHistory(previous);
  }

  function applyCrop(crop: PhotoCrop | undefined) {
    if (!activePhoto) return;
    commitTransaction();
    if (JSON.stringify(activePhoto.crop) !== JSON.stringify(crop)) {
      pushHistory(captureHistory([activeId]));
      const nextPhoto = { ...activePhoto, crop };
      if (activeDocument) {
        const nextDocument = reorientBrowserTemplateDocument(templates.find(template => template.id === activeTemplate), activePhoto, nextPhoto, activeDocument);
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
    const next = history.redo(entry => captureHistory(Object.keys(entry.documents)));
    if (!next) return;
    restoreHistory(next);
  }

  function updateLayers(patches: LayerPatch[], record = true) {
    if (!currentDocument.current) return;
    const togglesOnly = patches.every(({ patch }) => Object.keys(patch).every(key => key === "locked" || key === "visible"));
    if (!togglesOnly && selectionLocked(currentDocument.current, patches.map(item => item.id))) return;
    const changed = patches.filter(({ id, patch }) => {
      const layer = currentDocument.current!.layers.find(item => item.id === id);
      return layer && Object.entries(patch).some(([key, value]) => {
        const previous = layer[key as keyof WatermarkLayer];
        return typeof previous === "number" && typeof value === "number" ? Math.abs(previous - value) > 1e-9 : previous !== value;
      });
    });
    if (!changed.length) return;
    updateDocument(draft => {
      releaseLayoutRules(draft, changed, activePhoto ? calculateGeometry(activePhoto, draft) : undefined);
      for (const { id, patch } of changed) {
        const layer = draft.layers.find(item => item.id === id);
        if (layer) Object.assign(layer, patch);
      }
    }, record);
  }

  function arrangeLayers(patches: LayerPatch[], action: ArrangeAction, reference: AlignReference) {
    if (!activePhoto || !currentDocument.current || selectionLocked(currentDocument.current, selectedLayerIds)) return;
    updateDocument(draft => {
      commitArrangement(draft, patches, action, reference, calculateGeometry(activePhoto, draft));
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
    const selectedTemplate = templates.find((template) => template.id === defaultTemplateId) ?? templates[0];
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

  async function importNativePhotos(source: "files" | "folder" | string[]) {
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
      setImporting(true);
      setLoadState("loading");
      setMessage("正在查找照片…");
      const resolved = dropped ? await invoke<{ paths: string[]; failures: InspectReport["failures"]; ignored: number }>("resolve_photo_paths", { paths: source }) : null;
      const selectedPaths = resolved ? resolved.paths : source === "folder" && typeof selection === "string"
        ? await invoke<string[]>("list_image_files", { directory: selection })
        : selection ? (Array.isArray(selection) ? selection : [selection]) : [];
      if (importCancelRequested.current) { setLoadState("idle"); setMessage("已停止导入"); return; }
      if (!selectedPaths.length) {
        setLoadState("idle");
        setMessage(resolved?.failures.length ? `无法读取拖入项目：${resolved.failures[0].reason}` : "未找到 JPEG 或 PNG 照片");
        return;
      }
      const known = new Set(photos.map(photo => photo.path));
      const paths = [...new Set(selectedPaths)].filter(path => !known.has(path));
      if (!paths.length) {
        setLoadState("idle");
        setMessage("所选照片已在当前批次中");
        return;
      }
      setLoadState("loading");
      let imported = 0;
      let failed = resolved?.failures.length ?? 0;
      const orderedPaths = [...new Set([...restoredSession.current.paths, ...photos.map(photo => photo.path), ...paths])];
      const sourceOrder = new Map(orderedPaths.map((path, index) => [path, index]));
      await inspectPhotoPaths(paths, path => invoke<InspectReport>("inspect_images_resilient", {paths:[path]}), {
        activePath: paths[0], cancelled: () => importCancelRequested.current,
        onResult: report => {
          addPhotos(report.items, imported === 0);
          imported += report.items.length; failed += report.failures.length;
        },
        onProgress: (completed, total) => setMessage(`正在导入 ${completed}/${total} 张照片`),
      });
      setPhotos(current => [...current].sort((a,b) => (sourceOrder.get(a.path) ?? 0) - (sourceOrder.get(b.path) ?? 0)));
      setLoadState("idle");
      setMessage((importCancelRequested.current ? `已停止导入，已保留 ${imported} 张照片` : failed
        ? `已导入 ${imported} 张，${failed} 张无法读取`
        : `已导入 ${imported} 张照片`) + (resolved?.ignored ? `，已忽略 ${resolved.ignored} 个不支持的文件` : ""));
    } catch (error) {
      setLoadState("error");
      setMessage(String(error));
    } finally {
      importBusy.current = false; setImporting(false); setImportStopping(false);
    }
  }

  async function importBrowserPhotos(selectedFiles: File[]) {
    const files = selectedFiles.filter(file => /\.(jpe?g|png)$/iu.test(file.name));
    if (selectedFiles.length && !files.length) { setMessage("请添加 JPEG 或 PNG 照片"); return; }
    if (!files.length || importBusy.current) return;
    importBusy.current = true; importCancelRequested.current = false; setImportStopping(false); setImporting(true);
    setLoadState("loading");
    try {
      let imported = 0;
      let failed = 0;
      const known = new Set(photos.map(photo => photo.id));
      for (const [index, file] of files.entries()) {
        if (importCancelRequested.current) break;
        const id = `browser-${file.webkitRelativePath || file.name}-${file.size}-${file.lastModified}`;
        if (known.has(id)) continue;
        setMessage(`正在导入 ${index + 1}/${files.length} 张照片`);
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
        } catch {
          failed++;
        }
      }
      setLoadState("idle");
      setMessage(`${importCancelRequested.current ? "已停止导入，已保留" : "已导入"} ${imported} 张照片${failed ? `，${failed} 张无法读取` : ""}，浏览器预览不读取 EXIF`);
    } catch (error) {
      setLoadState("error");
      setMessage(`读取图片失败：${String(error)}`);
    } finally {
      importBusy.current = false; setImporting(false); setImportStopping(false);
    }
  }

  function handleImport(source: "files" | "folder" = "files") {
    if (loadState === "loading") return;
    if (isNative) void importNativePhotos(source);
    else (source === "folder" ? folderInput : fileInput).current?.click();
  }

  const dropBlockedReason = !sessionReady || loadState === "loading" ? "正在读取照片，请稍后再拖入"
    : projectBusy ? "正在处理项目，请稍后再拖入"
    : exportRunning || exportChecking ? "正在导出，请完成后再拖入"
    : showPhotoIssues || pendingTemplate || showContactSheet || showKeyboardHelp || showPreview || showCrop || showExport || exportResult || showTemplateDialog || showTemplateManager || showPersonalProfile || showProjectDialog || showBatchSync || interfaceSettings.open || closeDialog || pendingProjectSwitch || projectBusy || pendingRemoval || pendingRelink || pendingStorageRecovery ? "请先关闭弹窗，再拖入照片" : "";
  const photoDragging = usePhotoDrop({ native: isNative, blockedReason: dropBlockedReason,
    onPaths: paths => { void importNativePhotos(paths); },
    onFiles: files => { void importBrowserPhotos(files); }, onMessage: setMessage });

  function activatePhoto(id: string) {
    commitTransaction();
    setActiveId(id);
    currentDocument.current = documents[id];
    setSelectedLayerIds([]);
  }

  function toggleChecked(id: string,range=false) {
    const anchor=selectionAnchor.current;
    setCheckedIds(current=>selectPhotoRange(current,visiblePhotos.map(photo=>photo.id),range?anchor:undefined,id,!current.includes(id)));
    if(!range||!anchor)selectionAnchor.current=id;
  }

  function removePhotos(ids: string[], missingPaths: string[]) {
    const removed = new Set(ids);
    const remaining = photos.filter((photo) => !removed.has(photo.id));
    const removedPaths = new Set([...missingPaths, ...photos.filter(photo => removed.has(photo.id)).map(photo => photo.path)]);
    const saved = structuredClone(restoredSession.current);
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
    clearHistory();
    setMessage(`已从当前批次移除 ${removed.size + missingPaths.length} 张照片，原图未删除`);
    setPendingRemoval(null);
  }

  function applyTemplate(template: TemplateRecord, targetIds: string[]) {
    commitTransaction();
    pushHistory(captureHistory(targetIds));
    if (activePhoto && targetIds.includes(activeId)) {
      currentDocument.current = documentFromTemplate(template, activePhoto);
      setSelectedLayerIds([]);
    }
    setDocuments((current) => {
      const next = { ...current };
      for (const id of targetIds) {
        const photo = photos.find((item) => item.id === id);
        if (!photo) continue;
        next[id] = documentFromTemplate(template, photo);
      }
      return next;
    });
    setTemplateByPhoto((current) => ({ ...current, ...Object.fromEntries(targetIds.map((id) => [id, template.id])) }));
    setMessage(`已应用“${template.name}”到 ${targetIds.length} 张照片`);
  }

  function applyCurrentCanvas(targetIds: string[]) {
    const source = currentDocument.current ?? activeDocument;
    if (!source) return;
    const validIds = new Set(photos.map((photo) => photo.id));
    pushHistory(captureHistory(targetIds));
    setDocuments((current) => {
      const next = { ...current };
      for (const id of targetIds) {
        if (validIds.has(id)) next[id] = cloneDocument(source);
      }
      return next;
    });
    setTemplateByPhoto((current) => ({ ...current, ...Object.fromEntries(targetIds.filter((id) => validIds.has(id)).map((id) => [id, activeTemplate])) }));
    setMessage(`已将整套画布复制到 ${targetIds.length} 张照片`);
  }

  function applySelectiveBatch(options: BatchSyncOptions) {
    const source = currentDocument.current;
    if (!source || !activePhoto) return;
    commitTransaction();
    const changes = photos.filter(photo => photo.id !== activeId && checkedSet.has(photo.id) && documents[photo.id]).map(photo => ({photo,result:synchronizeDocument(source,documents[photo.id],options,activePhoto.overrides,photo.overrides)}));
    const changed = changes.filter(({result}) => result.changed);
    if (changed.length) {
      pushHistory(captureHistory(changed.map(({photo}) => photo.id)));
      setDocuments(current => ({...current,...Object.fromEntries(changed.map(({photo,result}) => [photo.id,result.document]))}));
      if(options.overrides) {
        const byId = new Map(changed.map(({photo,result}) => [photo.id,result.overrides]));
        setPhotos(current => current.map(photo => byId.has(photo.id) ? {...photo,overrides:byId.get(photo.id)} : photo));
      }
    }
    const skipped = changes.reduce((total,{result}) => total + result.skipped,0);
    setShowBatchSync(false);
    setMessage(`已将设置复制到 ${changed.length} 张照片${skipped ? `，跳过 ${skipped} 个未匹配或锁定的水印元素` : ""}`);
  }

  function updateCurrentTemplate() {
    if (!activePhoto || !activeDocument) return;
    const orientation = photoOrientation(activePhoto);
    setTemplates((current) => current.map((template) => template.id === activeTemplate ? {
      ...template,
      cover: activePhoto.thumbnailDataUrl,
      layouts: { ...template.layouts, [orientation]: cloneDocument(activeDocument) },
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
      layouts: { [orientation]: cloneDocument(activeDocument) },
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

  function duplicateTemplate(id: string) {
    const source = templates.find((template) => template.id === id);
    if (!source) return;
    const name = copyTemplateName(source.name, templates);
    setTemplates((current) => [...current, { ...structuredClone(source), id: `template-${crypto.randomUUID()}`, name, builtIn: false, updatedAt: Date.now() }]);
    setMessage(`已复制模板“${name}”`);
  }

  function deleteTemplate(id: string) {
    setTemplates((current) => current.filter((template) => template.id !== id));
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
    const result = importTemplates(templates, decisions);
    setTemplates(result.templates);
    if (restoreDefault && result.idMap[backupDefaultId]) setDefaultTemplateId(result.idMap[backupDefaultId]);
    setMessage(`已导入 ${result.imported} 个模板`);
  }

  function addLayer(source: LayerSource) {
    if ((activeDocument?.layers.length ?? 0) >= 100) { setMessage("每张照片最多支持 100 个文字图层"); return; }
    const added = nextLayer(source, activeDocument?.layers.length ?? 0);
    updateDocument((draft) => { draft.layers.push(added); });
    setSelectedLayerIds([added.id]);
    setInspectorTab("watermark"); setLibraryTab("elements");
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

  function updatePhotoOverride(source: LayerSource, value?: string) {
    if (!activePhoto || source === "custom" || activePhoto.overrides?.[source] === value || (activeDocument && selectionLocked(activeDocument, selectedLayerIds))) return;
    pushHistory(captureHistory([activePhoto.id]));
    setPhotos((current) => current.map((photo) => photo.id === activePhoto.id ? { ...photo, overrides: { ...photo.overrides, [source]: value } } : photo));
  }

  function createLayerGroup() {
    if (!activeDocument) return;
    const next = cloneDocument(activeDocument);
    if (!groupLayers(next, selectedLayerIds, crypto.randomUUID())) return;
    setEditingGroupId(undefined);
    replaceActiveDocument(next);
    setSelectedLayerIds(groupMembers(next, selectedLayerIds[0]));
  }

  function removeLayerGroup() {
    if (!activeDocument) return;
    const next = cloneDocument(activeDocument);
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

  function rememberProject(path: string, name: string) {
    const next=[{path,name,openedAt:Date.now()},...recentProjectsRef.current.filter(item=>item.path!==path)].slice(0,12);
    recentProjectsRef.current=next;
    setRecentProjects(next);
    try{localStorage.setItem(recentProjectsKey,JSON.stringify(next));storageError("projects","");}
    catch{storageError("projects","最近项目列表暂未保存，项目文件已经保留。");}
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
    importBusy.current=true;setProjectBusy(true);if(!pendingProjectSwitch && !closeDialog)setShowProjectDialog(true);setProjectError("");setProjectStatus("正在准备项目文件…");
    try {
      commitTransaction();
      const project=createPhotoProject(captureSession(),name,asNew?undefined:projectInfo?.id);
      let destination=asNew?undefined:projectInfo?.path;
      if(!destination) {
        const safeName=[...project.name.replace(/[<>:"/\\|?*\u0000-\u001f]/gu,"_")].slice(0,100).join("") || "未命名项目";
        const chosen=await save({title:"保存映框项目",defaultPath:`${safeName}.yingkuang.json`,filters:[{name:"映框项目",extensions:["json"]}]});
        if(typeof chosen!=="string"){setProjectStatus("");return false;}
        destination=projectFilePath(chosen);
      }
      project.savedAt=Date.now();
      const digest=await projectDigest(project.session);
      await invoke("write_project_file",{path:destination,content:JSON.stringify(project,null,2)});
      const info={id:project.id,name:project.name,path:destination,savedDigest:digest};
      restoredSession.current={...project.session,projectInfo:info};
      setProjectInfo(info);setProjectDirty(false);rememberProject(destination,project.name);setShowProjectDialog(false);setProjectStatus("");
      setMessage(`已保存项目“${project.name}”`);return true;
    }catch(error){setProjectError(`保存项目失败：${String(error)}`);setProjectStatus("");return false;}
    finally{importBusy.current=false;setProjectBusy(false);}
  }

  async function projectNeedsSave() {
    const session=captureSession();
    if(projectInfo?.path && projectInfo.savedDigest)return await projectDigest(session)!==projectInfo.savedDigest;
    return session.paths.length>0;
  }

  async function requestWindowClose() {
    if (!isNative || closeOperation.current) return;
    closeOperation.current = true; setCloseSaving(true);
    try {
      commitTransaction();
      flushSessionSave();
      setCloseError("");
      if (importBusy.current || exportBusy.current || loadState === "loading" || projectBusy || compressionBusy || editorRef.current?.isInteracting()) {
        setCloseDialog("busy"); return;
      }
      if (sessionWriteBlocked.current || sessionPersistError.current) {
        setCloseError(sessionPersistError.current || "工作记录需要先备份恢复。"); setCloseDialog("recovery"); return;
      }
      setCloseDialog("busy");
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
        const template=templates.find(template=>template.id===templateId) ?? templates.find(template=>template.id===defaultTemplateId) ?? templates[0];
        nextDocuments[photo.id]=saved.documentsByPath?.[photo.path] ?? documentFromTemplate(template,photo);
        nextTemplates[photo.id]=saved.documentsByPath?.[photo.path] ? templateId : template.id;
      }
      const active=nextPhotos.find(photo=>photo.path===saved.activePath) ?? nextPhotos[0];
      const nextCheckedIds=nextPhotos.filter(photo=>saved.checkedPaths?.includes(photo.path)).map(photo=>photo.id);
      const nextMissingPhotos=action.kind==="open"?action.prepared.failures:[];
      const nextExportSettings={...defaultExport,...saved.exportSettings,suffixMode:saved.exportSettings?.suffixMode ?? (saved.exportSettings?"custom":"template")};
      // Optional fields are hydrated on open. Compare later edits against that
      // same workspace representation, rather than treating defaults as edits.
      const digest=action.kind==="open"?await projectDigest(captureWorkspaceSnapshot({
        photos:nextPhotos,checkedIds:nextCheckedIds,documents:nextDocuments,activeId:active?.id??"",activePath:active?.path??"",
        saved,missingPhotos:nextMissingPhotos,templateByPhoto:nextTemplates,exportSettings:nextExportSettings,referenceEpoch:templateReferenceEpoch(templateReferences.current),
      })):undefined;
      const info:ProjectInfo=action.kind==="open"?{id:action.prepared.project.id,name:action.prepared.project.name,path:action.prepared.path,savedDigest:digest}:{id:crypto.randomUUID(),name:action.name,path:""};
      for(const photo of photos)releaseBrowserPhoto(photo.id);
      restoredSession.current={...saved,projectInfo:info};
      setPhotos(nextPhotos);setDocuments(nextDocuments);currentDocument.current=active?nextDocuments[active.id]:undefined;
      setTemplateByPhoto(nextTemplates);
      setMissingPhotos(nextMissingPhotos);setCheckedIds(nextCheckedIds);
      setActiveId(active?.id ?? "");setSelectedLayerIds([]);setEditingGroupId(undefined);setPhotoFilter(emptyPhotoFilter);clearHistory();
      setExportSettings(nextExportSettings);
      setSelectedExportPresets([]);lastFailedExports.current=[];setExportResult(null);setExportIssues([]);
      setProjectInfo(info);setProjectDirty(false);setWorkspaceEpoch(value=>value+1);setLoadState("idle");setDirectoryRelink(undefined);setPendingProjectSwitch(undefined);setShowProjectDialog(false);setProjectStatus("");
      if(action.kind==="open")rememberProject(action.prepared.path,info.name);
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
    } catch(error) { setExportIssues(current=>[...current.filter(issue=>issue.field!=="directory"),{field:"directory",message:`无法选择输出文件夹：${String(error)}`}]); }

  }

  async function startExport(retryPaths?: Set<string>,prepared?:ExportJob[]) {
    if (exportBlockedReason || exportBusy.current || compressionBusy) return;
    const batch = prepared||retryPaths?undefined:buildPresetBatch({ photos, documents, activeId, checkedIds, settings: exportSettings, templates, templateByPhoto },exportPresets.presets,selectedExportPresets);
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
        await ensureFontsLoaded(items.flatMap(item=>item.document.layers.filter(layer=>layer.source!=="signatureImage" && isVisible(layer,item.document.regions)).map(layer=>layer.fontFamily)));
        const byPath=new Map(photos.map(photo=>[photo.path,photo]));
        for (const item of items) {
          const photo=byPath.get(item.path);
          if(photo) {
            const frozenPhoto={...photo,overrides:item.overrides,crop:item.crop};
            if(hasLayoutRules(item.document)) item.document=resolveBrowserLayout(item.document,frozenPhoto);
            item.document=freezeExportText(item.document,frozenPhoto,true);
          }
        }
      }
      for (const job of jobs) {
        const preflight=await invoke<ExportPreflight>("preflight_export",{request:job.request});
        preflights.push(preflight);
        if(!preflight.ready) {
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
    setExportChecking(false);closeExport();setExportResult(null);setShowContactSheet(false);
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

  async function prepareContactSheet(layout:ContactSheetLayout,range:'selected'|'all',page?:number){
    let selected=range==='all'?photos:photos.filter(photo=>checkedIds.includes(photo.id));if(page!==undefined)selected=selected.slice(page*layout.columns*layout.rows,(page+1)*layout.columns*layout.rows);
    const settings={...exportSettings,size:'original' as const,targetKb:undefined,minQuality:undefined,metadata:'none' as const,includeGps:false,suffixMode:'custom' as const,suffix:'-联系表',range:'all' as const};
    const sheetDocuments=Object.fromEntries(selected.filter(photo=>documents[photo.id]).map(photo=>[photo.id,contactSheetDocument(documents[photo.id],layout.useTemplate)]));
    const plan=buildExportPlan({photos:selected,documents:sheetDocuments,activeId,checkedIds,settings});const issues=plan.issues.filter(issue=>issue.field!=='directory');if(issues.length)throw Error(issues[0].message);
    await ensureFontsLoaded(plan.items.flatMap(item=>item.document.layers.filter(layer=>layer.source!=="signatureImage"&&isVisible(layer,item.document.regions)).map(layer=>layer.fontFamily)));
    const byPath=new Map(selected.map(photo=>[photo.path,photo]));
    for(const item of plan.items){const photo=byPath.get(item.path)!;const frozen={...photo,overrides:item.overrides,crop:item.crop};if(hasLayoutRules(item.document))item.document=resolveBrowserLayout(item.document,frozen);item.document=freezeExportText(item.document,frozen,true);}
    const jobs=buildContactSheetJobs(plan.items,settings,layout);
    if(page!==undefined)jobs[0].request.items[0].contactSheet!.startIndex=page*layout.columns*layout.rows;
    return jobs;
  }
  async function previewContactSheet(layout:ContactSheetLayout,range:'selected'|'all',page=0){
    setCompressionBusy(true);try{const jobs=await prepareContactSheet(layout,range,page);return await invoke<string>("preview_contact_sheet",{request:{...jobs[0].request,items:jobs[0].request.items.slice(0,1)}});}finally{setCompressionBusy(false);}
  }
  async function exportContactSheet(layout:ContactSheetLayout,range:'selected'|'all'){
    setCompressionBusy(true);let jobs:ExportJob[];try{jobs=await prepareContactSheet(layout,range);}finally{setCompressionBusy(false);}await startExport(undefined,jobs);
  }
  async function generateCompressionPreview(job: ExportJob):Promise<CompressionPreviewResult>{
    const source=job.request.items[0];if(!source)throw Error("当前没有可预览的照片");
    const request=createExportRequest([source],job.request.settings);
    setCompressionBusy(true);
    try{
      const item=request.items[0],photo=photos.find(photo=>photo.path===item.path);if(!photo)throw Error("预览照片已不在当前项目中");
      await ensureFontsLoaded(item.document.layers.filter(layer=>layer.source!=="signatureImage"&&isVisible(layer,item.document.regions)).map(layer=>layer.fontFamily));
      const frozen={...photo,overrides:item.overrides,crop:item.crop};if(hasLayoutRules(item.document))item.document=resolveBrowserLayout(item.document,frozen);item.document=freezeExportText(item.document,frozen,true);
      return await invoke<CompressionPreviewResult>("preview_jpeg",{request});
    }finally{setCompressionBusy(false);}
  }
  function renderCompressionPreview(job: ExportJob, issues: ExportIssue[]) {
    if (!isNative || job.request.settings.format !== "jpeg") return null;
    const item = job.request.items[0];
    return <CompressionPreview key={job.name} fingerprint={JSON.stringify([item, job.request.settings])}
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
    setExportIssues([]);
  }

  function countCheckedMissingOriginals() {
    if (!missingPhotos.length) return 0;
    const savedChecks = new Set(restoredSession.current.checkedPaths);
    return missingPhotos.filter(photo => savedChecks.has(photo.path)).length;
  }

  function openExport() {
    const singlePhoto = photos.length + missingPhotos.length === 1;
    const hasSelection = selectedCount > 0 || countCheckedMissingOriginals() > 0;
    setExportTab("image");
    setExportSettings((current) => ({ ...current, range: singlePhoto || (current.range === "selected" && !hasSelection) ? "current" : current.range }));
    setExportIssues([]);
    setShowExport(true);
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
      exportBody.current?.querySelector<HTMLElement>(selector)?.focus();
    });
  }

  const exportBatchPlan = useMemo(() => showExport ? buildPresetBatch({
    photos,
    documents,
    activeId,
    checkedIds,
    settings: exportSettings,
    templates,
    templateByPhoto,
  },exportPresets.presets,selectedExportPresets,false) : emptyExportBatch, [showExport, activeId, checkedIds, documents, exportSettings, photos, templates, templateByPhoto,exportPresets.presets,selectedExportPresets]);
  const exportPlan=exportBatchPlan.plan;
  const hiddenExportCount = filtersActive ? exportPlan.items.filter(item => !visiblePhotoPaths.has(item.path)).length : 0;
  let missingExportCount = 0;
  if (showExport && exportSettings.range === "all") missingExportCount = missingPhotos.length;
  if (showExport && exportSettings.range === "selected") missingExportCount = countCheckedMissingOriginals();
  const visibleExportIssues = [
    ...exportBatchPlan.issues.filter(issue=>issue.field!=="directory"),
    ...exportIssues.filter((issue) => issue.field === "preflight" || issue.field === "directory"),
  ];

  const activeTemplateRecord = templates.find((item) => item.id === activeTemplate);
  const templatePhotoModified = useMemo(() => !!activePhoto && !!activeDocument && !!activeTemplateRecord &&
    !sameLayoutValue(activeDocument, resolveBrowserLayout(documentFromTemplate(activeTemplateRecord, activePhoto), activePhoto)),
    [activePhoto, activeDocument, activeTemplateRecord]);

  useEffect(() => {
    const viewShortcut = (event: KeyboardEvent) => {
      const help = event.key === "?" && !event.ctrlKey && !event.metaKey && !event.altKey;
      const fullscreen = event.key === "F11" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
      if (event.defaultPrevented || event.isComposing || (!help && !fullscreen)) return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        const owner = target.closest(".app-shell");
        if (owner && owner !== appShell.current) return;
        if (target.closest("input, textarea, select, [role=combobox], [contenteditable=true]")) return;
      }
      if (showPhotoIssues || pendingTemplate || showContactSheet || showKeyboardHelp || showPreview || showCrop || showExport || showTemplateDialog || showTemplateManager || showPersonalProfile || showProjectDialog || showBatchSync || interfaceSettings.open || closeDialog || pendingProjectSwitch || projectBusy || pendingRemoval || pendingRelink || pendingStorageRecovery || exportRunning || exportResult || editorRef.current?.isInteracting()) return;
      event.preventDefault();
      if (help && !event.repeat) { commitTransaction(); setShowKeyboardHelp(true); return; }
      if (!event.repeat && activePhoto && activeDocument) {
        commitTransaction(); setStartPreviewFullscreen(true); setShowPreview(true);
      }
    };
    window.addEventListener("keydown", viewShortcut);
    return () => window.removeEventListener("keydown", viewShortcut);
  }, [showPhotoIssues, showContactSheet, showKeyboardHelp, showPreview, showCrop, showExport, showTemplateDialog, showTemplateManager, showPersonalProfile, showProjectDialog, showBatchSync, interfaceSettings.open, closeDialog, pendingProjectSwitch, projectBusy, pendingRemoval, pendingRelink, pendingStorageRecovery, pendingTemplate, exportRunning, exportResult, activePhoto, activeDocument, commitTransaction]);

  const clearBatchDisabled = (!photos.length && !missingPhotos.length) || loadState === "loading" || exportRunning;

  return (
    <PersonalProfileContext.Provider value={profile}><div ref={appShell} style={interfaceStyle} className={`app-shell ${ui.libraryVisible ? "" : "hide-library"} ${ui.inspectorVisible ? "" : "hide-inspector"} ${ui.textScale > 1 ? "large-ui-text" : ""} ${isNative ? "native-window" : ""}${previewFullscreen ? " preview-fullscreen" : ""}`} onKeyDown={event => {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement;
      if (showPhotoIssues || pendingTemplate || showContactSheet || showKeyboardHelp || showPreview || showCrop || showExport || showTemplateDialog || showTemplateManager || showPersonalProfile || showProjectDialog || showBatchSync || interfaceSettings.open || closeDialog || pendingProjectSwitch || projectBusy || pendingRemoval || pendingRelink || pendingStorageRecovery || exportRunning || exportResult) return;
      if (editorRef.current?.isInteracting()) return;
      const command = event.ctrlKey || event.metaKey;
      if(isNative && command && event.key.toLowerCase()==="s") {event.preventDefault();target.blur();commitTransaction();void saveCurrentProject(projectInfo?.name ?? "未命名项目",event.shiftKey);return;}
      if(isNative && command && event.key.toLowerCase()==="o") {event.preventDefault();commitTransaction();void openPhotoProject();return;}
      const rangeUndo = target.closest('input[type="range"]') && command && ["z", "y"].includes(event.key.toLowerCase());
      if (target.closest("input, textarea, select, [role=combobox], [contenteditable=true]") && !rangeUndo) return;
      if (rangeUndo) commitTransaction();
      if (command && event.key.toLowerCase() === "z") { event.preventDefault(); event.shiftKey ? redo() : undo(); return; }
      if (command && event.key.toLowerCase() === "y") { event.preventDefault(); redo(); return; }
      if (command && event.key.toLowerCase() === "a" && activeDocument) {
        event.preventDefault(); setSelectedLayerIds(activeDocument.layers.filter(layer => isVisible(layer, activeDocument.regions)).map(layer => layer.id)); setInspectorTab("watermark"); setLibraryTab("elements"); return;
      }
      if (event.key === "Escape") { setSelectedLayerIds([]); return; }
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
        <input ref={fileInput} className="visually-hidden" type="file" aria-label="选择照片文件" accept="image/jpeg,image/png" multiple onChange={event => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ""; void importBrowserPhotos(files); }} />
        <input ref={(node) => { folderInput.current = node; node?.setAttribute("webkitdirectory", ""); }} className="visually-hidden" type="file" aria-label="选择照片文件夹" accept="image/jpeg,image/png" multiple onChange={event => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ""; void importBrowserPhotos(files); }} />
        <div className="brand-block"><img className="brand-mark" src={appIcon} alt="" /><h1>映框</h1></div>
        <div className="project-title"><strong title={activePhoto?.fileName}>{projectInfo?`${projectInfo.name} · `:""}{activePhoto?.fileName ?? "未导入照片"}</strong>
          {isNative && photos.length > 0 && <button className="project-save-action" type="button" aria-label="保存当前项目文件" disabled={!sessionReady || projectBusy || importing || exportRunning || !!sessionWriteBlocked.current}
            title={projectInfo?.path ? `保存到：${projectInfo.path}（Ctrl/Command+S）` : "本机会话恢复记录不能代替项目文件，点击保存项目"}
            onClick={() => { if (!editorRef.current?.isInteracting()) void saveCurrentProject(projectInfo?.name ?? "未命名项目"); }}>
            <FloppyDisk aria-hidden="true" />{projectBusy ? "正在处理项目…" : !projectInfo?.path ? "保存为项目" : projectDirty ? "有未保存修改 · 保存" : "项目文件已保存"}</button>}
        </div>
        <div className="header-actions">
          <button className="icon-button" type="button" aria-label="联系表与多图拼版" title={exportBlockedReason || "联系表与多图拼版"} disabled={!isNative||!!exportBlockedReason||!photos.length||exportRunning||compressionBusy} onClick={()=>{commitTransaction();setShowContactSheet(true);}}><SquaresFour/></button>
          <ThemeControl />
          <InterfaceSettingsButton onClick={() => { commitTransaction(); interfaceSettings.setOpen(true); }} />
          <button className="icon-button" type="button" aria-label="项目管理" title="项目管理（Ctrl/Command+S 保存，Ctrl/Command+O 打开）" disabled={!isNative || !sessionReady || loadState==="loading" || sessionWriteBlocked.current} onClick={()=>{if(editorRef.current?.isInteracting())return;commitTransaction();setProjectError("");setProjectStatus("");setShowProjectDialog(true);}}><FolderOpen /></button>
          <button className="icon-button" type="button" aria-label="个人署名与签名库" title="个人署名与签名库" onClick={()=>setShowPersonalProfile(true)}><TextT /></button>
          <button className="icon-button" type="button" aria-label="撤销" disabled={!canUndo} onClick={undo}><ArrowCounterClockwise /></button>
          <button className="icon-button" type="button" aria-label="重做" disabled={!canRedo} onClick={redo}><ArrowClockwise /></button>
          <span className="header-divider" />
          <button className="button secondary" type="button" aria-label="打开成品预览" title="成品预览（F11 直接全屏预览）" disabled={!activePhoto || !activeDocument} onClick={() => { if (editorRef.current?.isInteracting()) return; commitTransaction(); setStartPreviewFullscreen(false); setShowPreview(true); }}><Eye aria-hidden="true" /> 预览</button>
          <button className="button primary" type="button" aria-label="导出照片" title={exportBlockedReason || undefined} onClick={openExport} disabled={!!exportBlockedReason || !photos.length}><DownloadSimple /> 导出</button>
        </div>
      </header>

      <main className="workbench">
        <aside className={`watermark-panel${libraryCollapsed ? " collapsed" : ""}`} aria-label="模板与水印元素">
          <div className="resource-heading">
            <div className="resource-tabs" role="tablist" aria-label="模板与元素" hidden={libraryCollapsed} onKeyDown={event => {
              const tabs: LibraryTab[] = ["template", "elements"];
              const index = tabs.indexOf(libraryTab);
              const next = event.key === "Home" ? tabs[0] : event.key === "End" ? tabs[1]
                : event.key === "ArrowLeft" || event.key === "ArrowRight" ? tabs[1 - index] : null;
              if (next) { event.preventDefault(); event.stopPropagation(); setLibraryTab(next); document.getElementById(`tab-${next}`)?.focus(); }
            }}>
              <button id="tab-template" role="tab" aria-controls="panel-template" aria-selected={libraryTab === "template"} tabIndex={libraryTab === "template" ? 0 : -1} onClick={() => setLibraryTab("template")}><Stack /> 模板</button>
              <button id="tab-elements" role="tab" aria-controls="panel-elements" aria-selected={libraryTab === "elements"} tabIndex={libraryTab === "elements" ? 0 : -1} onClick={() => setLibraryTab("elements")}><TextT /> 元素</button>
            </div>
            <button className="layer-list-toggle" type="button" aria-label={libraryCollapsed ? "展开左侧面板" : "收起左侧面板"} title={libraryCollapsed ? "展开左侧面板" : "收起左侧面板"} aria-expanded={!libraryCollapsed} aria-controls="resource-content" onClick={() => setLibraryCollapsed(value => !value)}><CaretLeft aria-hidden="true" /></button>
          </div>
          <div className="resource-content" id="resource-content" hidden={libraryCollapsed}>
            {libraryTab === "template" && !libraryCollapsed && <div className="inspector-scroll resource-page" id="panel-template" role="tabpanel" aria-labelledby="tab-template">
              <TemplatePreviewScope><section className="inspector-section template-section">
                <div className="section-heading"><strong>选择模板</strong><TemplatePreviewRetry className="template-manage-link" /><button className="template-manage-link" type="button" onClick={() => setShowTemplateManager(true)}>管理模板库</button></div>
                <p className="section-help">{activePhoto ? "点击预览，将样式套用到当前照片。" : "点击模板可设置新照片的默认样式。"}</p>
                {!!photos.length && <label className="library-template-select"><span>新照片使用模板</span><SelectControl aria-label="新照片使用模板" value={defaultTemplateId} onChange={(event) => setDefaultTemplateId(event.currentTarget.value)}>{templates.map((template) => <option value={template.id} key={template.id}>{template.name}</option>)}</SelectControl><small>仅影响之后导入的照片</small></label>}
                <div className="template-list">{templates.map((template) => <div className="template-entry" key={template.id}><button className={`template-card ${activeTemplate === template.id ? "active" : ""}`} type="button" key={template.id} onClick={() => activeId ? applyTemplate(template, [activeId]) : setDefaultTemplateId(template.id)}><TemplatePreview template={template} photo={activePhoto} /><span className="template-card-copy"><strong title={template.name}>{template.name}</strong><small title={template.description}>{template.description}</small></span><span className="template-card-state">{activeTemplate === template.id ? activePhoto ? "重新套用" : "新照片默认" : activePhoto ? "套用" : "设为默认"}</span></button>{activePhoto && selectedCount > 0 && (selectedCount > 1 || !checkedSet.has(activeId)) && <button className="template-batch-action" type="button" onClick={() => { commitTransaction(); setPendingTemplate(template); }}>套用到已勾选 {selectedCount} 张</button>}</div>)}</div>
                {activePhoto && <><p className="template-photo-state" role="status">{templatePhotoModified ? "当前照片已调整 · 尚未更新到模板" : "当前照片与模板样式一致"}</p><p className="template-source-note">当前照片基于“{activeTemplateRecord?.name ?? "已删除的模板"}”。画布调整仅影响这张照片。</p><div className="template-actions"><button type="button" disabled={!activeTemplateRecord} title="将当前方向的样式保存到模板，其他已导入照片保持原样" onClick={updateCurrentTemplate}><FloppyDisk /> 更新原模板</button><button type="button" onClick={() => { setTemplateName(`${activeTemplateRecord?.name ?? "相框"} 副本`); setShowTemplateDialog(true); }}><Copy /> 另存为模板</button></div><p className="template-source-note">更新模板只影响之后套用的样式；重新套用会替换当前排版，可撤销。</p></>}
              </section></TemplatePreviewScope>
            </div>}
            <div className="resource-page" id="panel-elements" role="tabpanel" aria-labelledby="tab-elements" hidden={libraryTab !== "elements"}>
              <WatermarkLayers document={activeDocument} photo={activePhoto} selectedIds={selectedLayerIds} visible={!libraryCollapsed && libraryTab === "elements"}
                onOpenProfile={() => setShowPersonalProfile(true)}
                onSelect={(id, extend) => { if (!activeDocument) return; setSelectedLayerIds(current => selectGroupedLayer(activeDocument, current, id, extend, false, editingGroupId)); setInspectorTab("watermark"); setLibraryTab("elements"); }}
                onSelectionChange={ids => { setSelectedLayerIds(ids); if (ids.length) { setInspectorTab("watermark"); setLibraryTab("elements"); } }}
                onPatch={updateLayers} onAdd={addLayer} />
            </div>
          </div>
        </aside>

        <section className="editor-panel">
          <EditorWorkspace key={workspaceEpoch} photo={activePhoto} document={activeDocument} loading={loadState === "loading"} onImport={() => handleImport()} onCrop={() => { commitTransaction(); setShowCrop(true); }} onToggleSnap={() => setSnapEnabled(value => !value)} editorRef={editorRef} editingGroupId={editingGroupId} selectedLayerIds={selectedLayerIds} snapEnabled={snapEnabled} onSelectionChange={(ids) => { setSelectedLayerIds(ids); if (ids.length) { setInspectorTab("watermark"); setLibraryTab("elements"); } }} onLayersCommit={updateLayers} onArrangeCommit={arrangeLayers} />

          <div className={`status-bar ${loadState === "error" ? "error" : ""}`}><span>{message || (selectedLayers.length ? `已选：${selectedLayers.length === 1 ? selectedLayers[0].name : `${selectedLayers.length} 个元素`}` : activePhoto ? `${activePhoto.fileName}  ${activePhoto.megapixels.toFixed(1)} MP` : "准备就绪")}</span><div className="status-actions">{isNative && photos.length > 0 && <span className="save-status" title={projectInfo?.path}>{sessionPersistError.current ? "自动保存失败" : transactionStart.current ? "正在编辑" : projectInfo ? projectDirty ? "会话已保留 · 项目有修改" : "项目已保存" : "会话已保留 · 未保存项目"}</span>}<span>{activePhoto ? `${formatPixels(activePhoto)}  sRGB  预览` : "完全本地处理"}</span><button type="button" aria-label="快捷键帮助" title="快捷键帮助（?）" onClick={() => { if (editorRef.current?.isInteracting()) return; commitTransaction(); setShowKeyboardHelp(true); }}><Keyboard aria-hidden="true" /><span>快捷键</span></button></div></div>
        </section>

        <aside className="inspector-panel" aria-label="编辑参数">
          <div className="inspector-tabs" role="tablist" aria-label="编辑工具" onKeyDown={(event) => {
            const tabs: InspectorTab[] = ["frame", "watermark"];
            const index = tabs.indexOf(inspectorTab);
            const next = event.key === "ArrowRight" ? tabs[(index + 1) % tabs.length]
              : event.key === "ArrowLeft" ? tabs[(index + tabs.length - 1) % tabs.length]
                : event.key === "Home" ? tabs[0] : event.key === "End" ? tabs[tabs.length - 1] : null;
            if (next) { event.preventDefault(); setInspectorTab(next); document.getElementById(`tab-${next}`)?.focus(); }
          }}>
            <button id="tab-frame" role="tab" aria-selected={inspectorTab === "frame"} tabIndex={inspectorTab === "frame" ? 0 : -1} type="button" className={inspectorTab === "frame" ? "active" : ""} onClick={() => setInspectorTab("frame")}><FrameCorners /> 相框</button>
            <button id="tab-watermark" role="tab" aria-selected={inspectorTab === "watermark"} tabIndex={inspectorTab === "watermark" ? 0 : -1} type="button" className={inspectorTab === "watermark" ? "active" : ""} onClick={() => { setInspectorTab("watermark"); setLibraryTab("elements"); }}><TextT /> 水印</button>
          </div>
          {activeDocument && inspectorTab === "frame" ? (
            <div className="inspector-scroll" id="panel-frame" role="tabpanel" aria-labelledby="tab-frame">
              <details className="inspector-section frame-section" open={!ui.collapsedFrameSections?.includes("appearance")} onToggle={event => toggleFrameSection("appearance", event.currentTarget.open)}>
                <summary className="section-heading"><strong>相框外观</strong></summary>
                <Segmented label="相框类型" value={activeDocument.frame.type} options={[{ value: "blur", label: "照片模糊" }, { value: "solid", label: "纯色" }]} onChange={(value) => updateDocument((draft) => { draft.frame.type = value; })} />
                {activeDocument.frame.type === "blur" ? <><SliderRow label="模糊程度" value={activeDocument.frame.blur} min={0} max={70} onStart={beginTransaction} onEnd={commitTransaction} onChange={(value) => updateDocument((draft) => { draft.frame.blur = value; }, false)} /><SliderRow label="背景亮度" value={activeDocument.frame.brightness} min={30} max={130} suffix="%" onStart={beginTransaction} onEnd={commitTransaction} onChange={(value) => updateDocument((draft) => { draft.frame.brightness = value; }, false)} /></> : <ColorControl label="相框颜色" value={activeDocument.frame.color} photo={activePhoto} onChange={color=>updateDocument(draft=>{draft.frame.color=color;})} />}
              </details>
              <details className="inspector-section frame-section" open={!ui.collapsedFrameSections?.includes("spacing")} onToggle={event => toggleFrameSection("spacing", event.currentTarget.open)}>
                <summary className="section-heading"><strong>照片与基础留白</strong></summary>
                <label className="field"><span>固定画布比例</span><SelectControl aria-label="固定画布比例" value={activeDocument.frame.canvasRatio??0} onChange={event=>{const ratio=Number(event.currentTarget.value);updateDocument(draft=>{if(ratio)draft.frame.canvasRatio=ratio;else delete draft.frame.canvasRatio;});}}><option value="0">随照片和留白</option><option value="1">1:1 方形</option><option value="0.8">4:5 竖幅</option><option value={2/3}>2:3 竖幅</option><option value={1.5}>3:2 横幅</option><option value={16/9}>16:9 横幅</option>{activeDocument.frame.canvasRatio&&![1,.8,2/3,1.5,16/9].includes(activeDocument.frame.canvasRatio)&&<option value={activeDocument.frame.canvasRatio}>自定义 {activeDocument.frame.canvasRatio.toFixed(3)}:1</option>}</SelectControl></label><p className="field-hint">通过增加两侧或上下留白达到指定比例，照片保持原比例。</p>
                <SliderRow label="左右基础留白" value={activeDocument.frame.paddingX} min={0} max={20} suffix="%" step={0.1} onStart={beginTransaction} onEnd={commitTransaction} onChange={(value) => updateDocument((draft) => { draft.frame.paddingX = value; }, false)} /><SliderRow label="上下基础留白" value={activeDocument.frame.paddingY} min={0} max={20} suffix="%" step={0.1} onStart={beginTransaction} onEnd={commitTransaction} onChange={(value) => updateDocument((draft) => { draft.frame.paddingY = value; }, false)} /><SliderRow label="照片圆角" value={activeDocument.frame.radius} min={0} max={32} step={0.1} onStart={beginTransaction} onEnd={commitTransaction} onChange={(value) => updateDocument((draft) => { draft.frame.radius = value; }, false)} /><SliderRow label="照片阴影" value={activeDocument.frame.shadow} min={0} max={100} onStart={beginTransaction} onEnd={commitTransaction} onChange={(value) => updateDocument((draft) => { draft.frame.shadow = value; }, false)} />
              </details>
              <details className="inspector-section frame-section" open={!ui.collapsedFrameSections?.includes("regions")} onToggle={event => toggleFrameSection("regions", event.currentTarget.open)}>
                <summary className="section-heading"><strong>四边参数区</strong></summary><p className="section-help">上下区域占整宽，左右区域只占照片高度。区域尺寸同样按成品短边计算。</p>
                <div className="region-grid">{(Object.keys(regionLabels) as Array<Exclude<RegionId, "canvas">>).map((regionId) => { const settings = activeDocument.regions[regionId]; return <button type="button" className={settings.enabled ? "enabled" : ""} key={regionId} onClick={() => updateDocument((draft) => { draft.regions[regionId].enabled = !settings.enabled; })}><span>{regionLabels[regionId]}</span><small>{settings.enabled ? `${settings.extra}%` : "关闭"}</small></button>; })}</div>
                {(Object.keys(regionLabels) as Array<Exclude<RegionId, "canvas">>).filter((id) => activeDocument.regions[id].enabled).map((regionId) => <SliderRow key={regionId} label={`${regionLabels[regionId]}区额外空间`} value={activeDocument.regions[regionId].extra} min={0} max={30} step={0.1} suffix="%" onStart={beginTransaction} onEnd={commitTransaction} onChange={(value) => updateDocument((draft) => { draft.regions[regionId].extra = value; }, false)} />)}
              </details>
            </div>
          ) : activeDocument ? (
            <LayerInspector document={activeDocument} photo={activePhoto} selectedIds={selectedLayerIds}
              onOpenProfile={()=>setShowPersonalProfile(true)} editingGroupId={editingGroupId} onGroup={createLayerGroup} onUngroup={removeLayerGroup} onEditGroup={toggleGroupEditing}
              onPatch={updateLayers} onDelete={deleteSelectedLayers}
              onStart={beginTransaction} onEnd={commitTransaction} onOverride={updatePhotoOverride}
              onRange={changeDistributionRange} onClearRange={clearDistributionRange}
              onArrange={(action, reference) => editorRef.current?.arrange(action, reference)} />
          ) : <div className="inspector-empty" id={`panel-${inspectorTab}`} role="tabpanel" aria-labelledby={`tab-${inspectorTab}`}>导入照片后开始设置</div>}
        </aside>
        <PhotoFilmstrip count={photos.length}
          imports={<div className="library-import-actions">
            <button className="button secondary" type="button" onClick={() => handleImport()} disabled={loadState === "loading"}><Plus /> 添加照片</button>
            <details className="photo-action-menu" data-photo-menu>
              <summary aria-label="更多照片导入方式" title="更多照片导入方式" aria-disabled={loadState === "loading"} tabIndex={loadState === "loading" ? -1 : 0} onClick={event => { if (loadState === "loading") event.preventDefault(); }}><CaretUp aria-hidden="true" /></summary>
              <div className="photo-action-options"><button type="button" disabled={loadState === "loading"} onClick={event => { const menu = event.currentTarget.closest("details")!; menu.open = false; menu.querySelector("summary")?.focus(); handleImport("folder"); }}><FolderOpen /> 导入文件夹</button></div>
            </details>
          </div>}
          selection={<>
            <div className="photo-selection-summary"><strong>已勾选 {selectedCount} / {photos.length}</strong>{hiddenSelectedCount > 0 && <span>含筛选外 {hiddenSelectedCount} 张</span>}</div>
            <div className="photo-selection-actions" role="group" aria-label="照片批量选择">
              <button type="button" disabled={!visiblePhotos.length} onClick={() => setCheckedIds(current => selectVisiblePhotos(current, visiblePhotos.map(photo => photo.id), "all"))}>{filtersActive ? "全选结果" : "全选"}</button>
              <button type="button" disabled={!visiblePhotos.length} onClick={() => setCheckedIds(current => selectVisiblePhotos(current, visiblePhotos.map(photo => photo.id), "invert"))}>{filtersActive ? "反选结果" : "反选"}</button>
              <button type="button" disabled={!visibleSelectedCount} onClick={() => setCheckedIds(current => selectVisiblePhotos(current, visiblePhotos.map(photo => photo.id), "none"))}>{filtersActive ? "取消结果" : "取消选择"}</button>
            </div>
          </>}
          actions={<>
            {(photos.length>0||missingPhotos.length>0)&&<button className="library-check-button" type="button" aria-label="检查照片" disabled={loadState==="loading"||exportRunning} onClick={()=>{commitTransaction();setShowPhotoIssues(true);}}><WarningCircle aria-hidden="true" /> 检查</button>}
            {activeDocument && checkedIds.some(id => id !== activeId) && <button className="library-batch-button" type="button" onClick={() => { commitTransaction(); setShowBatchSync(true); }}>批量复制设置</button>}
            {!!photos.length && <details className="photo-filters" data-photo-menu>
              <summary>筛选{filtersActive ? ` · ${visiblePhotos.length}/${photos.length}` : ""}<CaretUp aria-hidden="true" /></summary>
              <div className="photo-filter-popover"><PhotoFilterFields value={photoFilter} onChange={setPhotoFilter} />
                {filtersActive && <div className="photo-filter-status"><p role="status">显示 {visiblePhotos.length} / {photos.length} 张{activePhoto && !visiblePhotoIds.has(activePhoto.id) ? "，当前编辑照片在筛选外" : ""}</p><button type="button" onClick={() => setPhotoFilter(emptyPhotoFilter)}>清除筛选</button></div>}
              </div>
            </details>}
            <div className="library-footer">
              <button className="library-remove-button" type="button" disabled={!selectedCount || loadState === "loading" || exportRunning} onClick={() => setPendingRemoval({ ids: checkedIds, missingPaths: [] })}><Trash /> 移除已选</button>
              <details className="photo-action-menu" data-photo-menu>
                <summary aria-label="更多照片移除操作" title="更多照片移除操作" aria-disabled={clearBatchDisabled} tabIndex={clearBatchDisabled ? -1 : 0} onClick={event => { if (clearBatchDisabled) event.preventDefault(); }}><CaretUp aria-hidden="true" /></summary>
                <div className="photo-action-options"><button className="library-clear-button" type="button" disabled={clearBatchDisabled} onClick={event => { const menu = event.currentTarget.closest("details")!; menu.open = false; menu.querySelector("summary")?.focus(); setPendingRemoval({ ids: photos.map(photo => photo.id), missingPaths: missingPhotos.map(photo => photo.path) }); }}><Trash /> 清空批次</button></div>
              </details>
            </div>
          </>}
          notice={(importing || Object.values(storageErrors).some(Boolean) || !!missingPhotos.length) && <>
            {importing && <div className="import-progress" role="status"><span>{importStopping ? "正在停止后续导入…" : "正在读取照片，已完成的照片会保留"}</span><button className="button secondary" type="button" disabled={importStopping} onClick={() => { importCancelRequested.current = true; setImportStopping(true); }}>停止后续导入</button></div>}
            {Object.values(storageErrors).some(Boolean) && <div className="storage-notice" role="alert">{Object.entries(storageErrors).filter(([, error]) => error).map(([scope, error]) => <div key={scope}><p>{error}</p>{isNative && (scope === "session" || scope === "templates") && <button className="button secondary" type="button" disabled={!sessionReady || loadState === "loading"} onClick={() => beginStorageRecovery(scope)}>备份并恢复{scope === "session" ? "工作记录" : "模板库"}</button>}{scope === "defaultTemplate" && <button className="button secondary" type="button" onClick={retryDefaultTemplateSave}>重试保存默认模板</button>}</div>)}</div>}
            {!!missingPhotos.length && <details className="missing-photos"><summary>{missingPhotos.length} 张原图暂不可用，编辑已保留</summary><p>选择移动后的原图，或恢复原路径后重新导入。</p>{missingPhotos.map(item => <div key={item.path}><strong>{item.path.split(/[\\/]/).pop()}</strong><small title={item.path}>{item.path}</small><small>{item.reason}</small><button className="button secondary" type="button" disabled={loadState === "loading"} aria-label={`重新定位 ${item.path.split(/[\\/]/).pop()}`} onClick={() => void selectReplacementPhoto(item.path)}><FolderOpen /> 重新定位原图</button><button className="button secondary" type="button" disabled={loadState === "loading"} aria-label={`移除缺失记录 ${item.path.split(/[\\/]/).pop()}`} onClick={() => setPendingRemoval({ ids: [], missingPaths: [item.path] })}>移除记录</button>{relinkError?.path === item.path && <small className="field-message" role="alert">{relinkError.message}</small>}</div>)}</details>}
          </>}>
          <PhotoList photos={visiblePhotos} activeId={activePhoto?.id} empty={!photos.length ? (
              <button className="library-empty" type="button" onClick={() => handleImport()}><ImageSquare /><strong>还没有照片</strong><span>添加照片或导入整个文件夹</span></button>
            ) : <div className="photo-filter-empty"><strong>没有匹配的照片</strong><p>试试缩短文件名，或清除方向筛选。</p></div>} renderPhoto={photo=>(
              <div key={photo.id} className={`photo-row ${photo.id === activePhoto?.id ? "active" : ""} ${checkedSet.has(photo.id) ? "checked" : ""}`}>
                <button type="button" className="photo-check-button" aria-label={`${checkedSet.has(photo.id) ? "取消勾选" : "勾选"} ${photo.fileName}`} aria-pressed={checkedSet.has(photo.id)} onClick={event => toggleChecked(photo.id,event.shiftKey)}><span className="check-control">{checkedSet.has(photo.id) && <Check weight="bold" />}</span></button>
                <button type="button" className="photo-open-button" aria-label={`预览 ${photo.fileName}`} aria-current={photo.id === activePhoto?.id ? "true" : undefined} onClick={() => activatePhoto(photo.id)}><img src={photo.thumbnailDataUrl} alt="" loading="lazy" decoding="async" /><span className="photo-row-copy"><strong title={photo.fileName}>{photo.fileName}</strong><small>{formatPixels(photo)}</small></span></button>
              </div>
            )}/>
        </PhotoFilmstrip>
      </main>

      {showTemplateManager && <TemplateManager templates={templates} officialCatalog={officialCatalog} overrideBases={overrideBases} updates={templateUpdates} defaultTemplateId={defaultTemplateId} photo={activePhoto} onClose={() => setShowTemplateManager(false)} onRename={renameTemplate} onDuplicate={duplicateTemplate} onDelete={deleteTemplate} onReset={resetTemplate} onImport={restoreTemplates} />}
      {showContactSheet&&<ContactSheetDialog photos={photos} documents={documents} checkedIds={checkedIds} missing={missingPhotos.length} directory={exportSettings.directory} format={exportSettings.format} quality={exportSettings.quality} onDirectory={selectOutputDirectory} onFormat={format=>setExportSettings(current=>({...current,format,targetKb:undefined}))} onQuality={quality=>setExportSettings(current=>({...current,quality}))} onPreview={previewContactSheet} onExport={exportContactSheet} onClose={()=>setShowContactSheet(false)}/>}
      {showProjectDialog && <ProjectDialog dependencies={projectDependencies([...Object.values(rawDocuments),...missingPhotos.flatMap(photo=>{const doc=restoredSession.current.documentsByPath?.[photo.path];return doc?[doc]:[];})],projectFonts.fonts.map(font=>font.family),profile,missingPhotos.length,Object.fromEntries(projectFonts.fonts.map(font=>[font.family,font.label])))} photoCount={photos.length+missingPhotos.length} relink={directoryRelink} onLocate={()=>void locateProjectDirectory()} onApplyRelink={()=>{try{restoreRelocatedPhotos(directoryRelink?.pairs??[]);setDirectoryRelink(undefined);setShowProjectDialog(false);}catch(error){setProjectError(String(error));}}} onCancelRelink={()=>setDirectoryRelink(undefined)} onPortable={name=>void savePortableProject(name)} project={projectInfo} dirty={projectDirty} busy={projectBusy} reading={projectReading} status={projectStatus} error={projectError} recent={recentProjects} onSave={(name,asNew)=>{void saveCurrentProject(name,asNew);}} onOpen={path=>{void openPhotoProject(path);}} onNew={name=>{void newPhotoProject(name);}} onRemoveRecent={path=>removeRecentProjects([path])} onDelete={deleteProjectFile} onCancelRead={()=>{projectCancelRequested.current=true;setProjectStatus("正在停止读取…");}} onClose={()=>{setDirectoryRelink(undefined);setShowProjectDialog(false);}} />}
      {pendingProjectSwitch && <Modal onClose={projectBusy?undefined:()=>setPendingProjectSwitch(undefined)}><section className="compact-dialog" role="dialog" aria-modal="true" aria-labelledby="project-switch-title" aria-busy={projectBusy}><div className="compact-dialog-header"><h2 id="project-switch-title">保存当前工作后切换？</h2></div><div className="compact-dialog-body"><p>当前工作尚未保存到项目文件。{pendingProjectSwitch.kind==="open"?`即将打开“${pendingProjectSwitch.prepared.project.name}”，包含 ${pendingProjectSwitch.prepared.project.session.paths.length} 张照片${pendingProjectSwitch.prepared.failures.length?`，其中 ${pendingProjectSwitch.prepared.failures.length} 张需要重新定位`:""}。`:`即将新建“${pendingProjectSwitch.name}”。`}原图与本机模板库保持不变。</p>{projectStatus&&<p role="status">{projectStatus}</p>}{projectError&&<p role="alert">{projectError}</p>}</div><footer><button className="button secondary" type="button" disabled={projectBusy} onClick={()=>setPendingProjectSwitch(undefined)}>取消切换</button><button className="button secondary" type="button" disabled={projectBusy} onClick={()=>{void performProjectSwitch(pendingProjectSwitch);}}>不保存并切换</button><button className="button primary" type="button" disabled={projectBusy} onClick={()=>{void saveBeforeProjectSwitch();}}>保存后切换</button></footer></section></Modal>}
      {showPhotoIssues && <PhotoIssuesDialog photos={photos} documents={documents} checkedIds={checkedIds}
        missing={missingPhotos} savedCheckedPaths={restoredSession.current.checkedPaths}
        onClose={()=>setShowPhotoIssues(false)} onRelink={path=>{setShowPhotoIssues(false);void selectReplacementPhoto(path);}}
        onLocate={(id,layerId)=>{setShowPhotoIssues(false);activatePhoto(id);setSelectedLayerIds([layerId]);setInspectorTab("watermark");setLibraryTab("elements");if(!ui.inspectorVisible||!ui.libraryVisible)try{interfaceSettings.save({...ui,inspectorVisible:true,libraryVisible:true});}catch(error){setMessage(String(error));}setLibraryCollapsed(false);}} />}
      {pendingTemplate && <Modal onClose={() => setPendingTemplate(undefined)}><section className="compact-dialog" role="dialog" aria-modal="true" aria-labelledby="batch-template-title">
        <div className="compact-dialog-header"><h2 id="batch-template-title">套用“{pendingTemplate.name}”到 {selectedCount} 张照片？</h2></div>
        <div className="compact-dialog-body"><p>替换已勾选照片的相框与水印排版，保留各照片的裁切、旋转和手动参数值，可一次撤销。</p>{hiddenSelectedCount > 0 && <p>包含筛选结果外的 {hiddenSelectedCount} 张照片。</p>}</div>
        <footer><button className="button secondary" type="button" onClick={() => setPendingTemplate(undefined)}>取消</button><button className="button primary" type="button" disabled={!selectedCount} onClick={() => { applyTemplate(pendingTemplate, checkedIds); setPendingTemplate(undefined); }}>套用到 {selectedCount} 张照片</button></footer>
      </section></Modal>}
      {showBatchSync && <BatchSyncDialog source={activePhoto} count={checkedIds.filter(id=>id!==activeId).length} hidden={checkedIds.filter(id=>id!==activeId&&!visiblePhotoIds.has(id)).length} selectedIds={selectedLayerIds} onApply={applySelectiveBatch} onApplyAll={()=>{applyCurrentCanvas(checkedIds.filter(id=>id!==activeId));setShowBatchSync(false);}} onClose={()=>setShowBatchSync(false)} />}
      {interfaceSettings.open && <InterfaceSettingsDialog settings={interfaceSettings} />}
      {showPersonalProfile && <PersonalProfileDialog profile={personalProfile.profile} error={personalProfile.error} onSave={personalProfile.save} onReset={personalProfile.reset} onClose={()=>setShowPersonalProfile(false)} />}
      {showKeyboardHelp && <KeyboardHelp native={isNative} onClose={() => setShowKeyboardHelp(false)} />}

      {pendingStorageRecovery && <StorageRecoveryDialog recovery={pendingStorageRecovery} onClose={() => setPendingStorageRecovery(null)} onRecovered={storageRecovered} />}

      {pendingRelink && <Modal onClose={() => setPendingRelink(null)}><section className="compact-dialog relink-dialog" role="dialog" aria-modal="true" aria-labelledby="relink-title">
        <div className="compact-dialog-header"><div><span>恢复编辑</span><h2 id="relink-title">确认原图的新位置</h2></div><button className="icon-button" type="button" aria-label="关闭" onClick={() => setPendingRelink(null)}><X /></button></div>
        <div className="compact-dialog-body"><img className="relink-preview" src={pendingRelink.photo.thumbnailDataUrl} alt="所选照片预览" /><p>原路径：<span className="relink-path">{pendingRelink.oldPath}</span></p><p>新路径：<span className="relink-path">{pendingRelink.photo.path}</span></p><p>新照片尺寸：{formatPixels(pendingRelink.photo)} px</p>
          {restoredSession.current.dimensionsByPath?.[pendingRelink.oldPath] && <p>原照片尺寸：{restoredSession.current.dimensionsByPath[pendingRelink.oldPath].width} × {restoredSession.current.dimensionsByPath[pendingRelink.oldPath].height} px</p>}
          <p>确认这是原来的照片。原排版、裁切、手动文字与勾选状态将保留；如果照片经过裁剪或旋转，请检查裁切区域和水印位置。</p>
        </div><footer><button data-modal-initial className="button secondary" type="button" onClick={() => setPendingRelink(null)}>取消</button><button className="button primary" type="button" onClick={confirmReplacementPhoto}>使用此照片恢复</button></footer>
      </section></Modal>}

      {pendingRemoval && <Modal onClose={() => setPendingRemoval(null)}><section className="compact-dialog" role="dialog" aria-modal="true" aria-labelledby="remove-title"><div className="compact-dialog-header"><div><span>照片批次</span><h2 id="remove-title">移除 {pendingRemoval.ids.length + pendingRemoval.missingPaths.length} 张照片？</h2></div><button className="icon-button" type="button" aria-label="关闭" onClick={() => setPendingRemoval(null)}><X /></button></div><div className="compact-dialog-body"><p>照片只会从当前批次移除，磁盘上的原图不会删除。这些照片在当前批次中的单独调整也会清除。</p>{pendingHiddenCount > 0 && <p>其中 {pendingHiddenCount} 张照片在当前筛选结果之外。</p>}{!!pendingRemoval.missingPaths.length && <p>包括 {pendingRemoval.missingPaths.length} 张缺失原图的编辑记录；移除后无法通过重新定位找回这些调整。</p>}</div><footer><button className="button secondary" type="button" onClick={() => setPendingRemoval(null)}>取消</button><button className="button primary" type="button" onClick={() => removePhotos(pendingRemoval.ids, pendingRemoval.missingPaths)}>确认移除</button></footer></section></Modal>}

      {showTemplateDialog && <Modal onClose={() => setShowTemplateDialog(false)}><section className="compact-dialog" role="dialog" aria-modal="true" aria-labelledby="template-title"><div className="compact-dialog-header"><div><span>模板库</span><h2 id="template-title">另存为新模板</h2></div><button className="icon-button" type="button" aria-label="关闭" onClick={() => setShowTemplateDialog(false)}><X /></button></div><div className="compact-dialog-body"><label className="field"><span>模板名称</span><input autoFocus className="text-input" maxLength={maxTemplateNameLength} value={templateName} onChange={(event) => setTemplateName(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === "Enter") saveNewTemplate(); }} /></label>{templateName && templateNameError(templateName, templates) && <p role="alert">{templateNameError(templateName, templates)}</p>}<p>保存当前方向的相框、四边区域、水印字段、字体和位置，并使用当前照片更新封面。</p></div><footer><button className="button secondary" type="button" onClick={() => setShowTemplateDialog(false)}>取消</button><button className="button primary" type="button" disabled={!!templateNameError(templateName, templates)} onClick={saveNewTemplate}>保存模板</button></footer></section></Modal>}

      {showExport && (
        <Modal onClose={exportChecking ? undefined : closeExport}>
          <section className="export-dialog" role="dialog" aria-modal="true" aria-labelledby="export-title" aria-busy={exportChecking}>
            <div className="export-dialog-header"><div><span>{exportSettings.range === "current" ? "单张导出" : "批量导出"}</span><h2 id="export-title">导出 {exportPlan.items.length} 张照片</h2></div><button data-export-close className="icon-button" type="button" aria-label="关闭" disabled={exportChecking} onClick={closeExport}><X /></button></div>
            <div className="export-body" ref={exportBody}>
              <fieldset className="export-main" disabled={exportChecking}>
                <div className="export-settings-tabs" hidden={selectedExportPresets.length>0} role="tablist" aria-label="导出设置" onKeyDown={event => {
                  const next = event.key === "Home" ? "image" : event.key === "End" ? "naming" : event.key === "ArrowLeft" || event.key === "ArrowRight" ? exportTab === "image" ? "naming" : "image" : null;
                  if (next) { event.preventDefault(); event.stopPropagation(); setExportTab(next); document.getElementById(`export-tab-${next}`)?.focus(); }
                }}>
                  <button id="export-tab-image" type="button" role="tab" aria-selected={exportTab === "image"} aria-controls="export-panel-image" tabIndex={exportTab === "image" ? 0 : -1} onClick={() => setExportTab("image")}>图像设置</button>
                  <button id="export-tab-naming" type="button" role="tab" aria-selected={exportTab === "naming"} aria-controls="export-panel-naming" tabIndex={exportTab === "naming" ? 0 : -1} onClick={() => setExportTab("naming")}>命名与隐私</button>
                </div>
                <div className="export-preset-area" hidden={exportTab !== "image" && !selectedExportPresets.length}>
                <ExportPresetControls library={exportPresets} settings={exportSettings} onSettings={setExportSettings} selected={selectedExportPresets} onSelected={setSelectedExportPresets} />
                </div>
                <div className="export-current-settings" hidden={selectedExportPresets.length>0}>
                <section className="export-section" id="export-panel-image" role="tabpanel" aria-labelledby="export-tab-image" hidden={exportTab !== "image"}>
                  <div className="export-grid">
                    <label className="field"><span>格式</span><SelectControl aria-label="格式" value={exportSettings.format} onChange={(event) => { const format = event.currentTarget.value as "jpeg" | "png"; setExportSettings((value) => ({ ...value, format, ...(format==="png"?{targetKb:undefined}:{}) })); }}><option value="jpeg">JPEG</option><option value="png">PNG</option></SelectControl></label>
                    <label className="field"><span>成品尺寸</span><SelectControl aria-label="成品尺寸" value={exportSettings.size} onChange={(event) => { const size = event.currentTarget.value as ExportSettings["size"]; setExportSettings((value) => ({ ...value, size, ...(size==="exact"?{width:value.width??2400,height:value.height??3000}:{}) })); }}><option value="original">保持主照片像素</option><option value="long-edge">指定成品长边</option><option value="exact">精确宽高像素</option></SelectControl></label>
                  </div>
                  {exportSettings.size==='exact'&&<><div className="field-grid">{(['width','height'] as const).map(key=><label className="field" key={key}><span>成品{key==='width'?'宽':'高'}度像素</span><input className="text-input" type="number" min="16" max="30000" step="1" aria-label={key==='width'?'精确成品宽度':'精确成品高度'} value={exportSettings[key]??(key==='width'?2400:3000)} onChange={event=>{const value=Number(event.currentTarget.value);setExportSettings(current=>({...current,[key]:value}));}}/></label>)}</div><p className="field-hint">增加留白适配宽高，不拉伸照片；精确尺寸允许放大小图。水印规则按成品画布重新排版。</p></>}
                  {exportSettings.size === "long-edge" && <label className={`field ${exportPlan.issues.some((issue) => issue.field === "longEdge") ? "field-error" : ""}`}><span>成品长边像素</span><input className="text-input" type="number" min="800" max="30000" step="1" value={exportSettings.longEdge} aria-invalid={exportPlan.issues.some((issue) => issue.field === "longEdge")} onChange={(event) => { const longEdge = Number(event.currentTarget.value); setExportSettings((value) => ({ ...value, longEdge })); }} />{exportPlan.issues.filter((issue) => issue.field === "longEdge").map((issue) => <small className="field-message" key={issue.message}>{issue.message}</small>)}</label>}
                  {exportSettings.size === "long-edge" && <label className="check-field"><input type="checkbox" checked={exportSettings.noUpscale} onChange={event => { const noUpscale = event.currentTarget.checked; setExportSettings(value => ({ ...value, noUpscale })); }} /><span><strong>不放大小图</strong><small>主照片保持原像素或缩小，含边框的成品不超过指定长边</small></span></label>}
                  {exportSettings.format === "jpeg" ? (
                    <><SliderRow label="JPEG 质量" value={exportSettings.quality} min={1} max={100} onChange={(quality) => setExportSettings((value) => ({ ...value, quality }))} />
                    <details className="export-compression" open={exportSettings.targetKb!==undefined || undefined}><summary>文件大小与压缩预览{exportSettings.targetKb!==undefined ? ` · 上限 ${exportSettings.targetKb} KiB` : ""}</summary><div>
                    <label className="check-field"><input type="checkbox" aria-label="限制 JPEG 文件大小" checked={exportSettings.targetKb!==undefined} onChange={event=>{const checked=event.currentTarget.checked;setExportSettings(value=>({...value,targetKb:checked?500:undefined,minQuality:value.minQuality??Math.min(40,value.quality)}));}}/><span>限制 JPEG 文件大小</span></label>
                    {exportSettings.targetKb!==undefined&&<div className="export-grid"><label className="field"><span>目标大小 · KiB</span><input className="text-input" type="number" min="16" max="100000" step="1" aria-label="JPEG 目标大小" value={exportSettings.targetKb} onChange={event=>{const targetKb=Number(event.currentTarget.value);setExportSettings(value=>({...value,targetKb}));}}/></label><label className="field"><span>最低允许质量</span><input className="text-input" type="number" min="1" max={exportSettings.quality} step="1" aria-label="JPEG 最低质量" value={exportSettings.minQuality??40} onChange={event=>{const minQuality=Number(event.currentTarget.value);setExportSettings(value=>({...value,minQuality}));}}/></label></div>}
                    {!selectedExportPresets.length && exportBatchPlan.jobs[0] && renderCompressionPreview(exportBatchPlan.jobs[0], exportPlan.issues)}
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
              <aside className="export-review" aria-label="导出摘要">
                <fieldset className="export-destination" disabled={exportChecking}>
                  <h3>导出到</h3>
                  <Segmented label="导出范围" value={exportSettings.range} options={[{ value: "current", label: "当前" }, { value: "selected", label: `已选 ${selectedCount}` }, { value: "all", label: `全部 ${photos.length}` }]} onChange={(range) => setExportSettings((value) => ({ ...value, range }))} />
                  {hiddenExportCount > 0 && <p className="export-filter-notice">本次包括筛选结果之外的 {hiddenExportCount} 张照片；筛选仅改变列表显示。</p>}
                  {missingExportCount > 0 && <p className="export-filter-notice export-missing-notice" role="status">本范围有 {missingExportCount} 张原图缺失，本次会跳过。可在照片条的「检查」中定位。</p>}
                  <label className="field"><span>输出文件夹</span><button className="directory-picker" type="button" aria-label="选择输出文件夹" aria-describedby={exportDirectoryId} title={exportSettings.directory || undefined} onClick={() => void selectOutputDirectory()}><FolderOpen /><span id={exportDirectoryId}>{exportSettings.directory || "选择本地文件夹"}</span></button></label>
                </fieldset>
                <div className="export-output-summary">
                <h3>输出预览</h3>
                {selectedExportPresets.length>0 && <div className="multi-export-summary"><strong>{exportBatchPlan.jobs.length} 个规格 · 共 {exportBatchPlan.jobs.reduce((sum,job)=>sum+job.request.items.length,0)} 份成品</strong>{exportBatchPlan.jobs.map((job,index)=><p key={index}><strong>{job.name}</strong><small>{job.request.settings.format.toUpperCase()} · {job.request.settings.size==="original"?"原始像素":job.request.settings.size==="exact"?`${job.request.settings.width} × ${job.request.settings.height}`:`${job.request.settings.longEdge}px 长边`}</small></p>)}</div>}
                <div><span>文件名示例</span><code>{exportPlan.sampleFileName}</code></div>
                {exportPlan.sampleDimensions && <div><span>样例成品</span><strong>{exportBatchPlan.jobs[0]?.request.settings.format.toUpperCase()} · {exportPlan.sampleDimensions} px</strong></div>}
                {!selectedExportPresets.length && <div><span>元数据与隐私</span><strong>{exportSettings.metadata === "none" ? "不保留元数据" : exportSettings.metadata === "basic" ? "基础拍摄信息" : "受支持的拍摄信息"} · {exportSettings.metadata !== "none" && exportSettings.includeGps ? "保留 GPS" : "不保留 GPS"}</strong></div>}
                </div>
                <ExportLayoutPreview jobs={exportBatchPlan.jobs} jobIssues={exportBatchPlan.jobIssues} photos={photos}
                  renderCompressionPreview={selectedExportPresets.length ? renderCompressionPreview : undefined} />
                {!!visibleExportIssues.length && <div className="export-issues" role="alert"><strong><WarningCircle /> 请先处理</strong><button className="restore-field" type="button" disabled={exportChecking} onClick={editExportIssue}>返回修改设置</button>{visibleExportIssues.map((issue, index) => <small key={`${issue.field}-${index}`}>{issue.message}</small>)}</div>}
                {!visibleExportIssues.length && <div className="export-ready"><Check /> {exportSettings.directory.trim()?"设置可用，开始前还会检查原图与输出目录。":"请选择输出文件夹，再开始导出。"}</div>}
              </aside>
            </div>
            <div className="export-dialog-footer"><span>原图不会被覆盖，设置会随上次工作自动恢复。</span><div><button className="button secondary" type="button" disabled={exportChecking} onClick={closeExport}>取消</button><button className="button primary" type="button" disabled={exportChecking || compressionBusy || (!!exportSettings.directory.trim() && exportBatchPlan.issues.length > 0)} onClick={() => void (exportSettings.directory.trim()?startExport():selectOutputDirectory())}>{compressionBusy?"正在生成压缩预览…":exportChecking ? "正在预检…" : !exportSettings.directory.trim() ? "选择输出目录" : isNative ? "预检并开始导出" : "保存设置"}</button></div></div>
          </section>
        </Modal>
      )}

      {exportRunning && exportProgress && (
        <Modal>
          <section className="progress-dialog" role="dialog" aria-modal="true" aria-labelledby="progress-title" aria-live="polite">
            <div className="progress-dialog-header"><span>批量导出</span><h2 id="progress-title">正在生成成品</h2></div>
            <div className="progress-body">
              <div className="progress-count"><strong>{exportProgress.current} / {exportProgress.total}</strong><span title={exportProgress.fileName}>{exportProgress.fileName}</span></div>
              <div className="progress-stage">{exportStageLabels[exportProgress.stage]} · <ExportElapsed startedAt={exportStartedAt} /></div>
              <progress aria-label="已处理照片" max={exportProgress.total || 1} value={exportProgress.completed} />
              <div className="progress-stats"><span>成功 {exportProgress.succeeded}</span><span>失败 {exportProgress.failed}</span><span>跳过 {exportProgress.skipped}</span></div>
              <p>按原图顺序逐张处理。取消会停止后续照片，已经完成的文件会保留。</p>
            </div>
            <div className="dialog-footer"><button className="button secondary" type="button" disabled={exportCancelling} onClick={() => void cancelExport()}>{exportCancelling ? "正在取消…" : "取消后续任务"}</button></div>
          </section>
        </Modal>
      )}

      {showPreview && activePhoto && activeDocument && <ResultPreview photo={activePhoto} document={activeDocument} photos={photos} documents={documents} startFullscreen={startPreviewFullscreen} onClose={() => setShowPreview(false)} onFullscreenChange={setPreviewFullscreen} />}
      {showCrop && activePhoto && <Suspense fallback={<CropLoading photo={activePhoto} onCancel={() => setShowCrop(false)} />}><CropEditor photo={activePhoto} onApply={applyCrop} onCancel={() => setShowCrop(false)} /></Suspense>}

      {closeDialog && <CloseDialog kind={closeDialog} busy={closeSaving} waiting={closeAfterWork} exporting={exportRunning} canSave={!sessionWriteBlocked.current} error={closeError || projectError} onCancel={() => { setCloseAfterWork(false); setCloseDialog(undefined); setCloseError(""); }} onDiscard={() => { void finishWindowClose(false); }} onSave={() => { void finishWindowClose(true); }} onWait={stop => { setCloseAfterWork(true); if (stop) void cancelExport(); }} />}

      {!closeDialog && !exportRunning && exportResult && (
        <Modal onClose={exportChecking ? undefined : () => setExportResult(null)}>
          <section className="result-dialog" role="dialog" aria-modal="true" aria-labelledby="result-title">
            <div className="result-dialog-header"><div><span>{exportResult.cancelled ? "任务已取消" : "批量导出"}</span><h2 id="result-title">{exportResult.cancelled ? "已停止后续导出" : exportResult.failed ? "导出完成，部分照片需要处理" : "导出完成"}</h2></div><button className="icon-button" type="button" aria-label="关闭" disabled={exportChecking} onClick={() => setExportResult(null)}><X /></button></div>
            <div className="result-body">
              <p className="export-elapsed">处理用时 {formatElapsed(exportResult.elapsedMs)}</p>
              {exportResult.cancelled && <p>未处理 {Math.max(0, exportResult.total - exportResult.succeeded - exportResult.failed - exportResult.skipped)} 张；已经完成的文件已保留。</p>}
              <div className="result-stats"><div><strong>{exportResult.succeeded}</strong><span>成功</span></div><div><strong>{exportResult.failed}</strong><span>失败</span></div><div><strong>{exportResult.skipped}</strong><span>跳过</span></div></div>
              {!!exportIssues.length && <div className="export-issues" role="alert"><strong>失败项预检未通过</strong>{exportIssues.map(({message}, index) => <small key={index}>{message}</small>)}</div>}
              {!!exportResult.failures.length && <details className="result-list" open><summary><WarningCircle /> 失败项目 · {exportResult.failures.length} 项</summary>{exportResult.failures.map((failure, index) => <div key={`${failure.path}-${index}`}><span title={failure.path || failure.fileName}>{failure.fileName}</span><small>{failure.reason}</small>{failure.path && <small className="result-source-path"><span>原图：</span><code>{failure.path}</code></small>}</div>)}</details>}
              {!!exportResult.warnings.length && <details className="result-list warning-list" open><summary><WarningCircle /> 导出提示 · {exportResult.warnings.length} 项</summary>{exportResult.warnings.map((warning) => <small key={warning}>{warning}</small>)}</details>}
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
