import { SelectControl } from "./SelectControl";
import noExifSamples from "../templates/no-exif.json";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type DragEvent,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen, TauriEvent } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  ArrowCounterClockwise,
  Aperture,
  BookOpen,
  CaretDown,
  Check,
  ClipboardText,
  ClockCounterClockwise,
  Copy,
  DownloadSimple,
  DeviceMobile,
  Export,
  FilmStrip,
  FloppyDisk,
  FolderOpen,
  FrameCorners,
  Globe,
  GridFour,
  MagnifyingGlass,
  MagnifyingGlassPlus,
  Moon,
  PencilSimple,
  Plus,
  Rows,
  SealCheck,
  SquaresFour,
  Star,
  Tag,
  Trash,
  UploadSimple,
  User,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { Modal } from "./Modal";
import { TemplatePreview, templatePreviewRatio, TemplatePreviewRetry, TemplatePreviewScope } from "./TemplatePreview";
import { builtInDefaultTemplateId, builtInTemplateChanges, type BuiltInTemplateCatalog } from "./builtin-template-catalog";
import type { TemplateUpdates } from "./use-template-updates";
import type { OverrideBases } from "./template-library";
import { diffTemplates, type TemplateChange } from "./template-diff";
import {
  maxTemplateNameLength,
  maxTemplateBackupBytes,
  templateNameError,
  templateConflictLookup,
  parseTemplateBackup,
  serializeSingleTemplateExport,
  serializeTemplateBackup,
  type ImportChoice,
  type ImportDecision,
  type TemplateBackup,
} from "./template-library";
import {
  buildInspectorPreviewPhoto,
  categoryLabel,
  defaultTemplatePreferences,
  effectiveTemplateCategory,
  filterAndSortTemplates,
  maxTemplateDescriptionLength,
  maxTemplateTagLength,
  maxTemplateTags,
  normalizeTemplateTags,
  suggestedTemplateTags,
  templateCategories,
  templateLayoutSummary,
  templateUsedFonts,
  type PreviewOrientationMode,
  type PreviewSampleMode,
  type TemplateManagerView,
  type TemplatePreferences,
  type TemplateScopeFilter,
  type TemplateSort,
} from "./template-organization";
import { builtinFonts, fontSnapshot, subscribeFonts } from "./font-library";
import { sourceDisplayName } from "./template-sources";
import type { TemplateSourcesController } from "./use-template-sources";
import { TemplateSourcesPanel } from "./TemplateSourcesPanel";
import type { PhotoAsset, TemplateCategory, TemplateRecord } from "./types";
import "./styles/templates.css";

const categoryIcons: Record<TemplateCategory, typeof Tag> = {
  minimal: FrameCorners,
  blur: Aperture,
  film: FilmStrip,
  editorial: BookOpen,
  dark: Moon,
  social: DeviceMobile,
  custom: Tag,
};

// Match the sidebar: vary widths so that each row has one common image height.
// Leave the last row at its usual scale and keep cards as keyed siblings.
const galleryGap = 14;
function galleryFrames(templates: TemplateRecord[], photo: PhotoAsset | undefined, width: number) {
  const ratios = templates.map(template => {
    const sample = photo ?? buildInspectorPreviewPhoto("standard", "auto", undefined, template);
    return sample ? templatePreviewRatio(template, sample) : 1;
  });
  const columns = Math.max(1, Math.floor((width + galleryGap) / (211 + galleryGap)));
  const cellWidth = (width + galleryGap) / columns - galleryGap;
  const frames: { width: number; aspectRatio: number }[] = [];
  while (frames.length < ratios.length) {
    const row = ratios.slice(frames.length, frames.length + columns);
    let height = cellWidth * row.length / row.reduce((sum, ratio) => sum + ratio, 0);
    // A wide cover beside a portrait must leave room for the title and actions.
    while (row.length > 1 && Math.min(...row) * height < 165) {
      row.pop();
      height = width - galleryGap * (row.length - 1);
      height /= row.reduce((sum, ratio) => sum + ratio, 0);
    }
    for (const aspectRatio of row) frames.push({ width: Math.floor(height * aspectRatio), aspectRatio });
  }
  return frames;
}

export type TemplateMetaPatch = {
  description?: string;
  category?: TemplateCategory;
  tags?: string[];
};

type Props = {
  templates: TemplateRecord[];
  officialCatalog: BuiltInTemplateCatalog;
  overrideBases: OverrideBases;
  updates: TemplateUpdates;
  sources?: TemplateSourcesController;
  onRemoveSource?: (id: string, keepFavorites: boolean) => Promise<boolean>;
  defaultTemplateId: string;
  activeTemplateId?: string;
  selectedPhotoCount?: number;
  photo?: PhotoAsset;
  preferences?: TemplatePreferences;
  onPreferencesChange?: (next: TemplatePreferences) => void;
  onToggleFavorite?: (id: string) => void;
  onApply?: (template: TemplateRecord) => void;
  onApplyPartial?: (template: TemplateRecord, mode: "frame" | "layers") => void;
  onBatch?: (template: TemplateRecord) => void;
  onSetDefault?: (id: string) => void;
  onUpdateMeta?: (id: string, patch: TemplateMetaPatch) => void;
  onDeriveOrientation?: (id: string, target: "landscape" | "portrait") => void;
  onClose: () => void;
  onRename: (id: string, name: string) => void;
  onDuplicate: (id: string) => { id: string; name: string } | void;
  onDelete: (id: string) => void;
  onReset: (id: string) => void;
  onImport: (decisions: ImportDecision[], backupDefaultId: string, restoreDefault: boolean) => void;
};

const isNative = "__TAURI_INTERNALS__" in window;

function InlineRenameField({
  inputRef,
  value,
  onChange,
  onCommit,
  onCancel,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  value: string;
  onChange: (next: string) => void;
  onCommit: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="template-rename" onClick={(event) => event.stopPropagation()}>
      <input
        ref={inputRef}
        className="text-input"
        aria-label="模板名称"
        maxLength={maxTemplateNameLength}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") {
            event.preventDefault();
            event.stopPropagation();
            if (!event.repeat) onCommit();
          }
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          }
        }}
      />
      <button className="icon-button" type="button" aria-label="保存名称" onClick={onCommit}>
        <FloppyDisk />
      </button>
    </div>
  );
}

function TemplateChanges({
  changes,
  localLabel = "本机当前",
  defaultOpen = false,
}: {
  changes: TemplateChange[];
  localLabel?: string;
  defaultOpen?: boolean;
}) {
  const groups = [...new Set(changes.map((change) => change.group))];
  return (
    <details className="template-diff" open={defaultOpen || undefined}>
      <summary>查看与原版模板的 {changes.length} 项差异</summary>
      <div className="template-diff-content">
        {groups.map((group) => (
          <section key={group}>
            <h3>{group}</h3>
            <dl>
              {changes
                .filter((change) => change.group === group)
                .map((change, index) => (
                  <div key={`${change.field}-${index}`} className="template-diff-field">
                    <dt>{change.field}</dt>
                    <dd>
                      <span>
                        <small>原版</small>
                        <code title={change.builtInValue}>{change.builtInValue}</code>
                      </span>
                      <span aria-hidden="true">→</span>
                      <span>
                        <small>{localLabel}</small>
                        <code title={change.localValue}>{change.localValue}</code>
                      </span>
                    </dd>
                  </div>
                ))}
            </dl>
          </section>
        ))}
      </div>
    </details>
  );
}

export function TemplateManager({
  templates,
  officialCatalog,
  overrideBases,
  updates,
  sources,
  onRemoveSource,
  defaultTemplateId,
  activeTemplateId,
  selectedPhotoCount = 0,
  photo,
  preferences,
  onPreferencesChange,
  onToggleFavorite,
  onApply,
  onApplyPartial,
  onBatch,
  onSetDefault,
  onUpdateMeta,
  onDeriveOrientation,
  onClose,
  onRename,
  onDuplicate,
  onDelete,
  onReset,
  onImport,
}: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const moreMenu = useRef<HTMLDetailsElement>(null);
  const updatePanelId = useId();
  const library = useRef<HTMLDivElement>(null);
  const renameInput = useRef<HTMLInputElement>(null);
  const lastEdit = useRef("");
  const dragDepth = useRef(0);

  const [localPrefs, setLocalPrefs] = useState<TemplatePreferences>(() => preferences ?? defaultTemplatePreferences());
  const effectivePrefs = preferences ?? localPrefs;

  function patchPrefs(patch: Partial<TemplatePreferences>) {
    const next: TemplatePreferences = { ...effectivePrefs, ...patch };
    if (onPreferencesChange) onPreferencesChange(next);
    else setLocalPrefs(next);
  }

  function handleToggleFavorite(id: string) {
    if (onToggleFavorite) {
      onToggleFavorite(id);
      return;
    }
    const exists = effectivePrefs.favorites.includes(id);
    patchPrefs({
      favorites: exists
        ? effectivePrefs.favorites.filter((item) => item !== id)
        : [id, ...effectivePrefs.favorites],
    });
  }

  const [showUpdates, setShowUpdates] = useState(false);
  const [showSources, setShowSources] = useState(false);
  const [backup, setBackup] = useState<TemplateBackup | null>(null);
  const [choices, setChoices] = useState<Record<number, ImportChoice | "">>({});
  const [restoreDefault, setRestoreDefault] = useState(true);
  const [editingId, setEditingId] = useState("");
  const [editingName, setEditingName] = useState("");
  const [pendingAction, setPendingAction] = useState<{ id: string; type: "delete" | "reset" } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState<TemplateScopeFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<TemplateCategory | "all">("all");
  const [query, setQuery] = useState("");
  const [confirmRollback, setConfirmRollback] = useState(false);
  const [draggingFile, setDraggingFile] = useState(false);

  const [selectedId, setSelectedId] = useState<string>(
    () =>
      (activeTemplateId && templates.some((item) => item.id === activeTemplateId) ? activeTemplateId : "") ||
      (templates.some((item) => item.id === defaultTemplateId) ? defaultTemplateId : "") ||
      templates[0]?.id ||
      "",
  );

  const [expandedPreview, setExpandedPreview] = useState(false);
  const [previewOrientation, setPreviewOrientation] = useState<PreviewOrientationMode>("auto");
  const [previewSample, setPreviewSample] = useState<PreviewSampleMode>(() => (photo ? "current" : "standard"));
  const [descDraft, setDescDraft] = useState("");
  const [tagDraft, setTagDraft] = useState("");

  const importedFonts = useSyncExternalStore(subscribeFonts, fontSnapshot, fontSnapshot);
  const availableFonts = useMemo(
    () => new Set([...builtinFonts.map((font) => font.family), ...importedFonts.fonts.map((font) => font.family)]),
    [importedFonts.fonts],
  );

  const favSet = useMemo(() => new Set(effectivePrefs.favorites), [effectivePrefs.favorites]);
  const recentSet = useMemo(() => new Set(effectivePrefs.recent), [effectivePrefs.recent]);

  const templateStatusMap = useMemo(() => {
    const map = new Map<
      string,
      {
        changes: TemplateChange[];
        latest?: TemplateRecord;
        upstream: TemplateChange[];
        category: TemplateCategory;
      }
    >();
    for (const template of templates) {
      const changes = template.builtIn
        ? overrideBases[template.id]
          ? diffTemplates(overrideBases[template.id], template)
          : builtInTemplateChanges(template, officialCatalog)
        : [];
      const latest = officialCatalog.templates.find((item) => item.id === template.id);
      const upstream = overrideBases[template.id] && latest ? diffTemplates(overrideBases[template.id], latest) : [];
      map.set(template.id, {
        changes,
        latest,
        upstream,
        category: effectiveTemplateCategory(template),
      });
    }
    return map;
  }, [templates, officialCatalog, overrideBases]);

  const localTemplates = useMemo(() => templates.filter((item) => !item.sourceId), [templates]);
  const sourceList = sources?.sources ?? [];
  const sourceNamesMap = useMemo(
    () => Object.fromEntries(sourceList.map((item) => [item.config.id, item.config.name])),
    [sourceList],
  );

  useEffect(() => {
    if (!filter.startsWith("source:")) return;
    const activeId = filter.slice("source:".length);
    if (!sourceList.some((item) => item.config.enabled && item.config.id === activeId)) {
      setFilter("all");
    }
  }, [filter, sourceList]);

  const scopeCounts = useMemo(() => {
    let official = 0;
    let personal = 0;
    let favorites = 0;
    let recent = 0;
    const bySource: Record<string, number> = {};
    const favBySource: Record<string, number> = {};
    for (const template of templates) {
      if (template.builtIn) official++;
      else if (template.sourceId) {
        bySource[template.sourceId] = (bySource[template.sourceId] ?? 0) + 1;
        if (favSet.has(template.id)) favBySource[template.sourceId] = (favBySource[template.sourceId] ?? 0) + 1;
      } else personal++;
      if (favSet.has(template.id)) favorites++;
      if (recentSet.has(template.id)) recent++;
    }
    return { all: templates.length, official, personal, favorites, recent, bySource, favBySource };
  }, [templates, favSet, recentSet]);

  const categoryCounts = useMemo(() => {
    const scoped = filterAndSortTemplates(templates, {
      scope: filter,
      favorites: effectivePrefs.favorites,
      recent: effectivePrefs.recent,
      sourceNames: sourceNamesMap,
    });
    const counts: Record<string, number> = { all: scoped.length };
    for (const cat of templateCategories) counts[cat.id] = 0;
    for (const template of scoped) {
      const cat = templateStatusMap.get(template.id)?.category ?? effectiveTemplateCategory(template);
      counts[cat] = (counts[cat] ?? 0) + 1;
    }
    return counts;
  }, [templates, filter, effectivePrefs.favorites, effectivePrefs.recent, templateStatusMap, sourceNamesMap]);

  const visibleTemplates = useMemo(
    () =>
      filterAndSortTemplates(templates, {
        scope: filter,
        category: categoryFilter,
        query,
        sort: effectivePrefs.managerSort,
        favorites: effectivePrefs.favorites,
        recent: effectivePrefs.recent,
        sourceNames: sourceNamesMap,
      }),
    [
      templates,
      filter,
      categoryFilter,
      query,
      effectivePrefs.managerSort,
      effectivePrefs.favorites,
      effectivePrefs.recent,
      sourceNamesMap,
    ],
  );

  // Keep selected template synced with available templates and active filters
  const selectedTemplate = useMemo(() => {
    const exact = templates.find((item) => item.id === selectedId);
    if (exact && (!visibleTemplates.length || visibleTemplates.some((item) => item.id === exact.id))) return exact;
    return visibleTemplates[0] ?? exact ?? templates[0];
  }, [templates, visibleTemplates, selectedId]);

  useEffect(() => {
    if (selectedTemplate && selectedTemplate.id !== selectedId) {
      setSelectedId(selectedTemplate.id);
    }
  }, [selectedTemplate, selectedId]);

  useEffect(() => {
    setDescDraft(selectedTemplate?.description ?? "");
    setTagDraft("");
    if (selectedTemplate) {
      if (previewOrientation === "landscape" && !selectedTemplate.layouts.landscape) setPreviewOrientation("auto");
      if (previewOrientation === "portrait" && !selectedTemplate.layouts.portrait) setPreviewOrientation("auto");
    }
  }, [selectedTemplate?.id, selectedTemplate?.description]);

  useEffect(() => {
    if (!photo && previewSample === "current") setPreviewSample("standard");
  }, [photo, previewSample]);

  useLayoutEffect(() => {
    const root = library.current;
    if (!root) return;
    if (editingId && renameInput.current) {
      lastEdit.current = editingId;
      renameInput.current.focus({ preventScroll: true });
      renameInput.current.select();
      renameInput.current.closest("article")?.scrollIntoView({ block: "nearest" });
    } else if (lastEdit.current) {
      const row = root.querySelector<HTMLElement>(`[data-template-id="${CSS.escape(lastEdit.current)}"]`);
      row?.querySelector<HTMLButtonElement>('button[title="重命名"]')?.focus({ preventScroll: true });
      lastEdit.current = "";
    }
  }, [editingId]);

  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && moreMenu.current?.open && !moreMenu.current.contains(event.target)) {
        moreMenu.current.open = false;
      }
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);

  useEffect(() => {
    if (!isNative) return;
    let cancelled = false;
    const disposers: Array<() => void> = [];
    const register = async (name: string, handler: (paths: string[]) => void) => {
      const unlisten = await listen<{ paths?: string[] }>(name, (event) => {
        if (!cancelled) handler(event.payload?.paths ?? []);
      });
      if (cancelled) unlisten();
      else disposers.push(unlisten);
    };
    void Promise.all([
      register(TauriEvent.DRAG_ENTER, () => setDraggingFile(true)),
      register(TauriEvent.DRAG_LEAVE, () => setDraggingFile(false)),
      register(TauriEvent.DRAG_DROP, (paths) => {
        setDraggingFile(false);
        const jsonPath = paths.find((item) => item.toLocaleLowerCase().endsWith(".json"));
        if (!jsonPath) {
          setError("请拖入 .json 格式的映框模板文件");
          return;
        }
        void invoke<string>("read_template_backup", { path: jsonPath })
          .then((text) => {
            if (!cancelled) receiveBackup(text);
          })
          .catch((cause) => {
            if (!cancelled) setError(`读取备份失败：${String(cause)}`);
          });
      }),
    ]).catch(() => {
      // Ignore native drag listener errors under minimal test harnesses
    });
    return () => {
      cancelled = true;
      disposers.forEach((dispose) => dispose());
    };
  }, []);

  function flashNotice(text: string) {
    setNotice(text);
    setError("");
  }

  function copy(id: string) {
    const result = onDuplicate(id);
    if (!result) return;
    // A personal copy must be reachable even from official/favorites/recent/source filters.
    if (
      filter === "official" ||
      filter === "favorites" ||
      filter === "recent" ||
      filter.startsWith("source:")
    ) {
      setFilter("personal");
    }
    if (categoryFilter !== "all") setCategoryFilter("all");
    if (query) setQuery("");
    setSelectedId(result.id);
    setEditingId(result.id);
    setEditingName(result.name);
    setError("");
    setNotice("");
  }

  function closeMoreMenu() {
    if (!moreMenu.current) return;
    moreMenu.current.open = false;
    moreMenu.current.querySelector("summary")?.focus();
  }

  async function openOfficialPackage() {
    setError("");
    try {
      const path = await open({ multiple: false, filters: [{ name: "映框官方模板包", extensions: ["json"] }] });
      if (typeof path === "string") await updates.importPackage(await invoke<string>("read_template_backup", { path }));
    } catch (cause) {
      setError(String(cause));
    }
  }

  function receiveBackup(source: string, suggestDefault = true) {
    try {
      const parsed = parseTemplateBackup(source);
      setBackup(parsed);
      setChoices({});
      setRestoreDefault(suggestDefault && parsed.templates.length > 1);
      setError("");
      setNotice("");
    } catch (cause) {
      setBackup(null);
      setChoices({});
      setError(String(cause instanceof Error ? cause.message : cause));
    }
  }

  async function openBackup() {
    setError("");
    if (!isNative) {
      fileInput.current?.click();
      return;
    }
    try {
      const path = await open({ multiple: false, filters: [{ name: "映框模板备份", extensions: ["json"] }] });
      if (typeof path !== "string") return;
      receiveBackup(await invoke<string>("read_template_backup", { path }));
    } catch (cause) {
      setError(`读取备份失败：${String(cause)}`);
    }
  }

  async function importFromClipboard() {
    setError("");
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setError("剪贴板中没有模板 JSON 内容");
        return;
      }
      receiveBackup(text);
    } catch {
      setError("无法读取剪贴板，请改用导入文件或拖拽 JSON 文件到窗口");
    }
  }

  async function readBrowserFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    await ingestFile(file);
  }

  async function ingestFile(file: File) {
    if (file.size > maxTemplateBackupBytes) {
      setError("模板备份文件超过 32 MB");
      return;
    }
    try {
      receiveBackup(await file.text());
    } catch (cause) {
      setError(`读取备份失败：${String(cause)}`);
    }
  }

  async function saveJson(content: string, fileName: string) {
    if (isNative) {
      const path = await save({ defaultPath: fileName, filters: [{ name: "JSON", extensions: ["json"] }] });
      if (typeof path === "string") {
        await invoke("write_template_backup", { path, content });
        return true;
      }
      return false;
    }
    const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  }

  async function exportBackup() {
    setError("");
    try {
      const backupDefaultId = localTemplates.some((item) => item.id === defaultTemplateId)
        ? defaultTemplateId
        : builtInDefaultTemplateId(officialCatalog);
      const saved = await saveJson(
        serializeTemplateBackup(localTemplates, backupDefaultId),
        `映框-模板备份-${new Date().toISOString().slice(0, 10)}.json`,
      );
      if (saved) {
        const hasExternal = templates.some((item) => !!item.sourceId);
        flashNotice(
          hasExternal
            ? `已导出 ${localTemplates.length} 个本机模板备份（外部源模板未包含在备份中）`
            : `已导出 ${localTemplates.length} 个本机模板备份`,
        );
      }
    } catch (cause) {
      setError(`备份失败：${String(cause)}`);
    }
  }

  async function exportSingleTemplate(template: TemplateRecord) {
    setError("");
    try {
      const safeName = template.name.replace(/[\\/:*?"<>|]/g, "-").slice(0, 48) || template.id;
      const saved = await saveJson(serializeSingleTemplateExport(template), `${safeName}.yingkuang-template.json`);
      if (saved) flashNotice(`已导出“${template.name}”（已移除本机照片封面与个人署名）`);
    } catch (cause) {
      setError(`导出模板失败：${String(cause)}`);
    }
  }

  function commitRename(template: TemplateRecord) {
    const name = editingName.trim();
    const issue = templateNameError(name, localTemplates, template.id);
    if (issue) {
      setError(issue);
      return;
    }
    onRename(template.id, name);
    setEditingId("");
    setError("");
  }

  function commitDescription() {
    if (!selectedTemplate || !onUpdateMeta) return;
    const cleaned = descDraft.trim().slice(0, maxTemplateDescriptionLength);
    if (cleaned !== selectedTemplate.description) {
      onUpdateMeta(selectedTemplate.id, { description: cleaned });
    }
  }

  function addTag(raw: string) {
    if (!selectedTemplate || !onUpdateMeta) return;
    const clean = raw.trim().slice(0, maxTemplateTagLength);
    if (!clean) return;
    const current = selectedTemplate.tags ?? [];
    if (current.length >= maxTemplateTags) {
      setError(`每个模板最多添加 ${maxTemplateTags} 个标签`);
      return;
    }
    if (current.some((item) => item.toLocaleLowerCase() === clean.toLocaleLowerCase())) {
      setTagDraft("");
      return;
    }
    onUpdateMeta(selectedTemplate.id, { tags: normalizeTemplateTags([...current, clean]) });
    setTagDraft("");
    setError("");
  }

  function removeTag(tag: string) {
    if (!selectedTemplate || !onUpdateMeta) return;
    const next = (selectedTemplate.tags ?? []).filter((item) => item !== tag);
    onUpdateMeta(selectedTemplate.id, { tags: next });
  }

  function applyImport() {
    if (!backup) return;
    const decisions: ImportDecision[] = backup.templates.map((template, index) => {
      const conflict = conflicts[index];
      return { template, conflictId: conflict?.id, choice: conflict ? (choices[index] as ImportChoice) : "copy" };
    });
    if (decisions.some((decision) => !decision.choice)) {
      setError("请逐项处理同名或同 ID 的模板");
      return;
    }
    onImport(decisions, backup.defaultTemplateId, restoreDefault);
    setBackup(null);
    setError("");
  }

  function resolveAllConflicts(choice: ImportChoice) {
    if (!backup) return;
    const next: Record<number, ImportChoice> = {};
    conflicts.forEach((conflict, index) => {
      if (conflict) next[index] = choice;
    });
    setChoices((current) => ({ ...current, ...next }));
    setError("");
  }

  function handleDragEnter(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.stopPropagation();
    dragDepth.current++;
    setDraggingFile(true);
  }

  function handleDragOver(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.stopPropagation();
  }

  function handleDragLeave(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.stopPropagation();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDraggingFile(false);
  }

  function handleDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    dragDepth.current = 0;
    setDraggingFile(false);
    const file = Array.from(event.dataTransfer.files).find((item) =>
      item.name.toLocaleLowerCase().endsWith(".json") || item.type === "application/json",
    );
    if (!file) {
      setError("请拖入 .json 格式的映框模板文件");
      return;
    }
    void ingestFile(file);
  }

  const conflicts = useMemo(
    () => backup ? backup.templates.map(templateConflictLookup(localTemplates)) : [],
    [backup, localTemplates],
  );
  const backupConflicts = conflicts.filter(Boolean).length;
  const unresolved = conflicts.some((item, index) => item && !choices[index]);
  const defaultName = templates.find((template) => template.id === defaultTemplateId)?.name;
  const viewMode: TemplateManagerView = effectivePrefs.managerView;
  const hasActiveFilter = filter !== "all" || categoryFilter !== "all" || query.trim().length > 0;

  const selectedStatus = selectedTemplate ? templateStatusMap.get(selectedTemplate.id) : undefined;
  const selectedChanges = selectedStatus?.changes ?? [];
  const selectedUpstream = selectedStatus?.upstream ?? [];
  const selectedLatest = selectedStatus?.latest;
  const selectedCategory = selectedStatus?.category ?? (selectedTemplate ? effectiveTemplateCategory(selectedTemplate) : "minimal");
  const [grid, setGrid] = useState<HTMLDivElement | null>(null);
  const [gridWidth, setGridWidth] = useState(0);
  useLayoutEffect(() => {
    if (!grid) return;
    const measure = () => setGridWidth(Math.floor(grid.getBoundingClientRect().width));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [grid]);
  const frames = useMemo(
    () => viewMode === "grid" && gridWidth ? galleryFrames(visibleTemplates, photo, gridWidth) : [],
    [visibleTemplates, photo, gridWidth, viewMode],
  );
  const selectedStats = selectedTemplate ? templateLayoutSummary(selectedTemplate) : null;
  const selectedFonts = useMemo(() => (selectedTemplate ? templateUsedFonts(selectedTemplate) : []), [selectedTemplate]);
  const inspectorPreviewPhoto = useMemo(
    () =>
      selectedTemplate
        ? buildInspectorPreviewPhoto(previewSample, previewOrientation, photo, selectedTemplate)
        : photo,
    [selectedTemplate, previewSample, previewOrientation, photo],
  );
  const availableTagSuggestions = useMemo(() => {
    const existing = new Set((selectedTemplate?.tags ?? []).map((item) => item.toLocaleLowerCase()));
    return suggestedTemplateTags.filter((tag) => !existing.has(tag.toLocaleLowerCase())).slice(0, 6);
  }, [selectedTemplate?.tags]);

  const scopeItems: ReadonlyArray<{ id: TemplateScopeFilter; label: string; count: number; icon: typeof SquaresFour }> = [
    { id: "all", label: "全部", count: scopeCounts.all, icon: SquaresFour },
    { id: "official", label: "官方模板", count: scopeCounts.official, icon: SealCheck },
    { id: "personal", label: "我的模板", count: scopeCounts.personal, icon: User },
    { id: "favorites", label: "我的收藏", count: scopeCounts.favorites, icon: Star },
    { id: "recent", label: "最近使用", count: scopeCounts.recent, icon: ClockCounterClockwise },
  ];

  function selectScope(nextScope: TemplateScopeFilter) {
    setFilter(nextScope);
    if (library.current) library.current.scrollTop = 0;
  }

  function resetFilters() {
    setFilter("all");
    setCategoryFilter("all");
    setQuery("");
    if (library.current) library.current.scrollTop = 0;
  }

  return (
    <TemplatePreviewScope>
      <Modal onClose={onClose}>
        <section
          className="template-manager"
          role="dialog"
          aria-modal="true"
          aria-labelledby="manager-title"
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <header className="template-manager-header">
            <div className="template-manager-heading">
              <h2 id="manager-title">模板库</h2>
              <span className="template-manager-count">共 {templates.length} 个模板</span>
              {defaultName && (
                <span className="template-default-readout" title={`新照片默认模板：${defaultName}`}>
                  <span>默认</span>
                  <strong>{defaultName}</strong>
                </span>
              )}
            </div>
            <div className="template-manager-toolbar-actions">
              <TemplatePreviewRetry />
              <button
                className="button secondary"
                type="button"
                aria-expanded={showUpdates}
                aria-controls={updatePanelId}
                onClick={() => setShowUpdates((value) => !value)}
              >
                {updates.candidate && <span className="template-update-dot" aria-hidden="true" />}
                {updates.busy ? "模板更新…" : updates.candidate ? "模板更新 · 有新版" : "模板更新"}
              </button>
              <details
                className="template-more-menu"
                ref={moreMenu}
                onBlur={(event) => {
                  if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) {
                    event.currentTarget.open = false;
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && event.currentTarget.open) {
                    event.preventDefault();
                    event.stopPropagation();
                    closeMoreMenu();
                  }
                }}
              >
                <summary className="button secondary">
                  更多 <CaretDown aria-hidden="true" />
                </summary>
                <div className="template-more-options">
                  <button
                    type="button"
                    onClick={() => {
                      closeMoreMenu();
                      void openBackup();
                    }}
                  >
                    <UploadSimple aria-hidden="true" />
                    导入模板
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      closeMoreMenu();
                      void importFromClipboard();
                    }}
                  >
                    <ClipboardText aria-hidden="true" />
                    从剪贴板导入
                  </button>
                  <button
                    type="button"
                    title="预览并导入三款不依赖拍摄参数的横竖相框"
                    onClick={() => {
                      closeMoreMenu();
                      receiveBackup(JSON.stringify(noExifSamples), false);
                    }}
                  >
                    <FrameCorners aria-hidden="true" />
                    添加无参数模板
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      closeMoreMenu();
                      void exportBackup();
                    }}
                  >
                    <DownloadSimple aria-hidden="true" />
                    备份模板
                  </button>
                </div>
              </details>
              <button className="icon-button quiet" type="button" aria-label="关闭模板库" onClick={onClose}>
                <X />
              </button>
            </div>
          </header>

          <input
            ref={fileInput}
            className="visually-hidden"
            type="file"
            aria-label="导入模板备份文件"
            tabIndex={-1}
            accept=".json,application/json"
            onChange={(event) => void readBrowserFile(event)}
          />

          <div id={updatePanelId} className="template-update-panel" aria-label="官方模板更新" hidden={!showUpdates}>
            <div className="template-update-heading">
              <div>
                <strong>官方模板源 · {updates.current.version}</strong>
                <small>检查更新时联网，下载后可离线使用。照片与个人模板始终保留在本机。</small>
              </div>
              <button
                className="button secondary"
                type="button"
                disabled={!updates.native || !updates.ready || updates.busy}
                onClick={() => void updates.check()}
              >
                {updates.busy ? "正在处理…" : "检查更新"}
              </button>
            </div>
            <div className="template-update-actions">
              <button
                type="button"
                disabled={!updates.native || !updates.ready || updates.busy || !updates.canApply}
                onClick={() => void openOfficialPackage()}
              >
                导入官方模板包
              </button>
              {updates.previousVersion && (
                <button
                  type="button"
                  disabled={updates.busy || !updates.canApply}
                  onClick={() => setConfirmRollback(true)}
                >
                  恢复上一版 · {updates.previousVersion}
                </button>
              )}
              {sources && (
                <button
                  type="button"
                  onClick={() => {
                    setShowUpdates(false);
                    setShowSources(true);
                  }}
                >
                  管理模板源与 CDN 镜像 ({sourceList.length + 1})
                </button>
              )}
            </div>
            {updates.candidate && (
              <div className="template-update-candidate">
                <strong>发现新版 · {updates.candidate.index.version}</strong>
                <p>{updates.candidate.index.notes || "官方模板有更新"}</p>
                <small>
                  {updates.candidate.index.templateCount} 个官方模板 · {(updates.candidate.index.bytes / 1024).toFixed(1)} KB · 本机修改和已编辑照片保持不变
                </small>
                <button
                  className="button primary"
                  type="button"
                  disabled={updates.busy || !updates.canApply || !updates.candidate.signed.compatible}
                  onClick={() => void updates.install()}
                >
                  更新官方模板
                </button>
              </div>
            )}
            {!updates.native && <p>在线更新与官方模板包导入在桌面版中提供。</p>}
            {updates.message && <p role="status">{updates.message}</p>}
            {updates.error && (
              <p className="template-update-error" role="alert">
                {updates.error}
              </p>
            )}
          </div>

          {!showUpdates && (updates.busy || updates.message || updates.error) && (
            <div className="template-update-feedback">
              {updates.busy && <p role="status">正在处理模板更新…</p>}
              {updates.message && <p role="status">{updates.message}</p>}
              {updates.error && (
                <p className="template-update-error" role="alert">
                  {updates.error}
                </p>
              )}
            </div>
          )}

          {error && (
            <p className="template-manager-error" role="alert">
              {error}
            </p>
          )}
          {!error && notice && (
            <p className="template-manager-toast" role="status">
              {notice}
            </p>
          )}

          {backup ? (
            <div className="template-import-view">
              <div className="template-import-header">
                <div className="template-import-heading">
                  <strong>检查导入内容</strong>
                  <span>
                    {backup.templates.length} 个模板
                    {backupConflicts > 0 ? ` · 其中 ${backupConflicts} 个与现有模板重名或同 ID` : " · 无冲突，可直接导入"}
                  </span>
                </div>
                {backupConflicts > 0 && (
                  <div className="template-import-batch-actions" role="group" aria-label="批量处理冲突">
                    <button className="button secondary" type="button" onClick={() => resolveAllConflicts("copy")}>
                      冲突全留副本
                    </button>
                    <button className="button secondary" type="button" onClick={() => resolveAllConflicts("skip")}>
                      冲突全跳过
                    </button>
                    <button className="button secondary" type="button" onClick={() => resolveAllConflicts("overwrite")}>
                      冲突全覆盖
                    </button>
                  </div>
                )}
              </div>
              <div className="template-import-body" ref={library} data-preview-scroll>
                <div className="template-import-list">
                  {backup.templates.map((template, index) => {
                    const conflict = conflicts[index];
                    return (
                      <div className="template-import-row" key={`${template.id}-${index}`}>
                        <TemplatePreview template={template} photo={photo} defer={backup.templates.length > 12} />
                        <div className="template-import-copy">
                          <strong>{template.name}</strong>
                          <small>{conflict ? `与现有“${conflict.name}”冲突` : "新增模板"}</small>
                        </div>
                        {conflict ? (
                          <SelectControl
                            aria-label={`处理 ${template.name}`}
                            value={choices[index] ?? ""}
                            onChange={(event) => {
                              const choice = event.currentTarget.value as ImportChoice;
                              setChoices((current) => ({ ...current, [index]: choice }));
                            }}
                          >
                            <option value="">选择处理方式</option>
                            <option value="overwrite">覆盖现有</option>
                            <option value="copy">保留副本</option>
                            <option value="skip">跳过</option>
                          </SelectControl>
                        ) : (
                          <span className="template-import-new">
                            <Check /> 新增
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
                <label className="template-restore-default">
                  <input
                    type="checkbox"
                    checked={restoreDefault}
                    onChange={(event) => setRestoreDefault(event.currentTarget.checked)}
                  />
                  <span>同时恢复备份中的新照片默认模板</span>
                </label>
              </div>
              <footer className="template-import-footer">
                <div>
                  <button className="button secondary" type="button" onClick={() => setBackup(null)}>
                    返回模板库
                  </button>
                  <button className="button primary" type="button" disabled={unresolved} onClick={applyImport}>
                    确认导入
                  </button>
                </div>
              </footer>
            </div>
          ) : showSources && sources ? (
            <TemplateSourcesPanel
              updates={updates}
              sources={sources}
              favoriteCountBySource={scopeCounts.favBySource}
              onBack={() => setShowSources(false)}
              onOpenOfficialPackage={() => void openOfficialPackage()}
              onRequestOfficialRollback={() => setConfirmRollback(true)}
              onRemoveSource={async (id, keepFavs) => {
                const ok = onRemoveSource ? await onRemoveSource(id, keepFavs) : await sources.removeSource(id);
                if (ok && filter === `source:${id}`) setFilter("all");
                return ok;
              }}
            />
          ) : (
            <div className="template-manager-workspace">
              <aside className="template-nav" aria-label="模板分类与来源">
                <div className="template-nav-scroll">
                  <div className="template-nav-group" role="group" aria-label="模板来源">
                    <h3 className="template-nav-label">视图与来源</h3>
                    {scopeItems.map(({ id, label, count, icon: Icon }) => (
                      <button
                        key={id}
                        type="button"
                        className={`template-nav-item${count === 0 && id !== "all" ? " is-empty" : ""}`}
                        aria-pressed={filter === id}
                        onClick={() => selectScope(id)}
                      >
                        <Icon aria-hidden="true" />
                        <span>{label}</span>
                        <span className="template-nav-count">{count}</span>
                      </button>
                    ))}
                  </div>

                  {sourceList.some((item) => item.config.enabled) && (
                    <div className="template-nav-group" role="group" aria-label="自定义模板源">
                      <h3 className="template-nav-label">外部模板源</h3>
                      {sourceList
                        .filter((item) => item.config.enabled)
                        .map((item) => {
                          const count = scopeCounts.bySource[item.config.id] ?? 0;
                          const scopeKey = `source:${item.config.id}` as const;
                          return (
                            <button
                              key={item.config.id}
                              type="button"
                              className={`template-nav-item${count === 0 ? " is-empty" : ""}`}
                              aria-pressed={filter === scopeKey}
                              onClick={() => selectScope(scopeKey)}
                            >
                              {item.config.kind === "local" ? (
                                <FolderOpen aria-hidden="true" />
                              ) : (
                                <Globe aria-hidden="true" />
                              )}
                              <span>{item.config.name}</span>
                              <span className="template-nav-count">{count}</span>
                            </button>
                          );
                        })}
                    </div>
                  )}

                  <div className="template-nav-group" role="group" aria-label="风格分类">
                    <h3 className="template-nav-label">风格分类</h3>
                    <button
                      type="button"
                      className="template-nav-item"
                      aria-pressed={categoryFilter === "all"}
                      onClick={() => setCategoryFilter("all")}
                    >
                      <Tag aria-hidden="true" />
                      <span>全部风格</span>
                      <span className="template-nav-count">{categoryCounts.all ?? 0}</span>
                    </button>
                    {templateCategories.map((cat) => {
                      const count = categoryCounts[cat.id] ?? 0;
                      const Icon = categoryIcons[cat.id];
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          className={`template-nav-item${count === 0 ? " is-empty" : ""}`}
                          aria-pressed={categoryFilter === cat.id}
                          onClick={() => setCategoryFilter(cat.id)}
                        >
                          <Icon aria-hidden="true" />
                          <span>{cat.label}</span>
                          <span className="template-nav-count">{count}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="template-nav-footer">
                  <button
                    type="button"
                    className="template-source-summary"
                    onClick={() => {
                      if (sources) {
                        setShowUpdates(false);
                        setShowSources(true);
                      } else {
                        setShowUpdates((value) => !value);
                      }
                    }}
                  >
                    <span>
                      <strong>{sources ? "模板源管理" : "官方源"}</strong>
                      <small>
                        {updates.candidate
                          ? `官方有新版 ${updates.candidate.index.version}`
                          : sourceList.length > 0
                            ? `官方 + ${sourceList.length} 个外部源`
                            : `官方 ${updates.current.version}`}
                      </small>
                    </span>
                    {updates.candidate && <span className="template-update-dot" aria-hidden="true" />}
                  </button>
                </div>
              </aside>

              <section className="template-gallery-pane" aria-label="模板列表">
                <div className="template-gallery-toolbar">
                  <div className="template-search-field">
                    <MagnifyingGlass aria-hidden="true" />
                    <input
                      type="search"
                      data-modal-initial
                      aria-label="搜索模板"
                      placeholder="搜索名称、说明、标签或字体…"
                      value={query}
                      onChange={(event) => setQuery(event.currentTarget.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Escape" && query) {
                          event.preventDefault();
                          event.stopPropagation();
                          setQuery("");
                        }
                      }}
                    />
                    {query && (
                      <button
                        type="button"
                        className="template-search-clear"
                        aria-label="清空搜索"
                        onClick={() => setQuery("")}
                      >
                        <X />
                      </button>
                    )}
                  </div>
                  <div className="template-gallery-controls">
                    <SelectControl
                      aria-label="排序方式"
                      value={effectivePrefs.managerSort}
                      onChange={(event) => patchPrefs({ managerSort: event.currentTarget.value as TemplateSort })}
                    >
                      <option value="default">默认排序</option>
                      <option value="recent">最近使用</option>
                      <option value="updated">最近修改</option>
                      <option value="name">按名称</option>
                    </SelectControl>
                    <div className="template-view-toggle" role="group" aria-label="浏览视图">
                      <button
                        type="button"
                        aria-label="网格视图"
                        title="网格视图"
                        aria-pressed={viewMode === "grid"}
                        onClick={() => patchPrefs({ managerView: "grid" })}
                      >
                        <GridFour aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label="列表视图"
                        title="列表视图"
                        aria-pressed={viewMode === "list"}
                        onClick={() => patchPrefs({ managerView: "list" })}
                      >
                        <Rows aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="template-manager-body" ref={library} data-preview-scroll>
                  {hasActiveFilter && (
                    <div className="template-filter-bar">
                      <span>
                        显示 {visibleTemplates.length} / {templates.length} 个模板
                        {categoryFilter !== "all" ? ` · ${categoryLabel(categoryFilter)}` : ""}
                        {query.trim() ? ` · “${query.trim()}”` : ""}
                      </span>
                      <button type="button" onClick={resetFilters}>
                        重置筛选
                      </button>
                    </div>
                  )}

                  {visibleTemplates.length > 0 ? (
                    <div
                      className={`template-manager-list ${viewMode === "grid" ? "is-grid" : "is-list"}`}
                      ref={viewMode === "grid" ? setGrid : undefined}
                      style={viewMode === "grid" ? { columnGap: galleryGap } : undefined}
                    >
                      {visibleTemplates.map((template, index) => {
                        const status = templateStatusMap.get(template.id);
                        const changes = status?.changes ?? [];
                        const upstream = status?.upstream ?? [];
                        const cat = status?.category ?? effectiveTemplateCategory(template);
                        const isSelected = selectedTemplate?.id === template.id;
                        const selectionHandlers = {
                          onClick: () => setSelectedId(template.id),
                          onDoubleClick: () => {
                            if (photo && onApply) {
                              onApply(template);
                              onClose();
                            }
                          },
                        };
                        const isDefault = template.id === defaultTemplateId;
                        const isFav = favSet.has(template.id);
                        const isEditing = editingId === template.id;
                        const layoutBrief =
                          template.layouts.landscape && template.layouts.portrait
                            ? "横竖"
                            : template.layouts.landscape
                              ? "横图"
                              : "竖图";

                        if (viewMode === "grid") {
                          const modified = template.builtIn && (changes.length > 0 || !!overrideBases[template.id]);
                          const featured = template.builtIn && template.tags?.includes("精选");
                          return (
                            <article
                              className={`template-manager-row template-gallery-card${isSelected ? " is-selected" : ""}`}
                              style={{ width: frames[index]?.width }}
                              data-template-id={template.id}
                              key={template.id}
                              title={template.name}
                            >
                              <button
                                type="button"
                                className="template-card-stage"
                                aria-pressed={isSelected}
                                aria-label={`预览 ${template.name}`}
                                {...selectionHandlers}
                              >
                                <TemplatePreview
                                  template={template}
                                  photo={photo}
                                  aspectRatio={frames[index]?.aspectRatio}
                                  maxSize={640}
                                  defer={visibleTemplates.length > 12}
                                />
                              </button>
                              <div className="template-card-footer">
                                <div className="template-card-title-row">
                                  {isEditing ? (
                                    <InlineRenameField
                                      inputRef={renameInput}
                                      value={editingName}
                                      onChange={setEditingName}
                                      onCommit={() => commitRename(template)}
                                      onCancel={() => setEditingId("")}
                                    />
                                  ) : (
                                    <button
                                      type="button"
                                      className="template-card-select-btn"
                                      aria-pressed={isSelected}
                                      {...selectionHandlers}
                                    >
                                      {template.name}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="icon-button quiet template-card-fav"
                                    aria-pressed={isFav}
                                    aria-label={`${isFav ? "取消收藏" : "收藏"} ${template.name}`}
                                    title={isFav ? "取消收藏" : "收藏模板"}
                                    onClick={() => handleToggleFavorite(template.id)}
                                  >
                                    <Star weight={isFav ? "fill" : "regular"} aria-hidden="true" />
                                  </button>
                                </div>
                                <div className="template-card-meta">
                                  <span className="template-card-sub">
                                    {categoryLabel(cat)}
                                    <span className={template.builtIn ? "visually-hidden" : undefined}>
                                      {" · "}{sourceDisplayName(template, sourceList)}
                                    </span>
                                    {layoutBrief !== "横竖" && ` · ${layoutBrief}`}
                                  </span>
                                  {isDefault && <span className="template-inline-pill">默认</span>}
                                  {upstream.length > 0 && <span className="template-inline-pill">有新版</span>}
                                  {modified && <span className="template-inline-pill is-warning">已修改</span>}
                                  {featured && !isDefault && !modified && !upstream.length && (
                                    <span className="template-featured">精选</span>
                                  )}
                                  {!isEditing && (
                                    <div className="template-card-quick-actions">
                                      <button
                                        className="icon-button quiet"
                                        type="button"
                                        aria-label={`复制 ${template.name}`}
                                        title="复制模板"
                                        onClick={(event) => {
                                          event.stopPropagation();
                                          copy(template.id);
                                        }}
                                      >
                                        <Copy />
                                      </button>
                                      {!template.sourceId && (
                                        <button
                                          className="icon-button quiet"
                                          type="button"
                                          aria-label={`重命名 ${template.name}`}
                                          title="重命名"
                                          onClick={(event) => {
                                            event.stopPropagation();
                                            setSelectedId(template.id);
                                            setEditingId(template.id);
                                            setEditingName(template.name);
                                            setError("");
                                          }}
                                        >
                                          <PencilSimple />
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </article>
                          );
                        }

                        return (
                          <article
                            className={`template-manager-row${isSelected ? " is-selected" : ""}`}
                            data-template-id={template.id}
                            key={template.id}
                            title={template.name}
                            onClick={() => setSelectedId(template.id)}
                          >
                            <div className="template-list-thumb">
                              <TemplatePreview
                                template={template}
                                photo={photo}
                                maxSize={320}
                                defer={visibleTemplates.length > 12}
                              />
                            </div>
                            <div className="template-manager-copy">
                              {isEditing ? (
                                <InlineRenameField
                                  inputRef={renameInput}
                                  value={editingName}
                                  onChange={setEditingName}
                                  onCommit={() => commitRename(template)}
                                  onCancel={() => setEditingId("")}
                                />
                              ) : (
                                <div className="template-list-title">
                                  <button
                                    type="button"
                                    className="template-list-select-btn"
                                    aria-pressed={isSelected}
                                    {...selectionHandlers}
                                  >
                                    {template.name}
                                  </button>
                                  {isDefault && <span className="template-inline-pill">默认</span>}
                                  {upstream.length > 0 && <span className="template-inline-pill">有新版</span>}
                                  {template.builtIn && (changes.length > 0 || overrideBases[template.id]) && (
                                    <span className="template-inline-pill is-warning">已修改</span>
                                  )}
                                </div>
                              )}
                              <small>{template.description || "暂无模板说明"}</small>
                              <span>
                                {sourceDisplayName(template, sourceList)} · {categoryLabel(cat)} ·{" "}
                                {template.layouts.landscape && template.layouts.portrait
                                  ? "横竖布局"
                                  : template.layouts.landscape
                                    ? "横图布局"
                                    : "竖图布局"}
                              </span>
                            </div>
                            <div className="template-manager-actions" onClick={(event) => event.stopPropagation()}>
                              <button
                                className={`icon-button quiet${isFav ? " is-favorited" : ""}`}
                                type="button"
                                aria-pressed={isFav}
                                aria-label={`${isFav ? "取消收藏" : "收藏"} ${template.name}`}
                                title={isFav ? "取消收藏" : "收藏模板"}
                                onClick={() => handleToggleFavorite(template.id)}
                              >
                                <Star weight={isFav ? "fill" : "regular"} />
                              </button>
                              <button
                                className="icon-button quiet"
                                type="button"
                                aria-label={`复制 ${template.name}`}
                                title="复制模板"
                                onClick={() => copy(template.id)}
                              >
                                <Copy />
                              </button>
                              {!template.sourceId && (
                                <button
                                  className="icon-button quiet"
                                  type="button"
                                  aria-label={`重命名 ${template.name}`}
                                  title="重命名"
                                  onClick={() => {
                                    setSelectedId(template.id);
                                    setEditingId(template.id);
                                    setEditingName(template.name);
                                    setError("");
                                  }}
                                >
                                  <PencilSimple />
                                </button>
                              )}
                              {!template.sourceId && (
                                <button
                                  className="icon-button quiet"
                                  type="button"
                                  aria-label={`${template.builtIn ? "重置" : "删除"} ${template.name}`}
                                  title={template.builtIn ? "重置内置模板" : "删除模板"}
                                  onClick={() =>
                                    setPendingAction({ id: template.id, type: template.builtIn ? "reset" : "delete" })
                                  }
                                >
                                  {template.builtIn ? <ArrowCounterClockwise /> : <Trash />}
                                </button>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="template-empty-state" role="status">
                      <SquaresFour aria-hidden="true" />
                      <p>
                        {query.trim() || categoryFilter !== "all"
                          ? "没有符合当前筛选条件的模板。"
                          : filter === "favorites"
                            ? "还没有收藏模板，点击模板名称旁的星标即可收藏。"
                            : filter === "recent"
                              ? "暂无最近使用记录，套用模板后会自动出现在这里。"
                              : filter === "personal"
                                ? "还没有个人模板，可复制官方模板，或将当前样式另存为模板。"
                                : "暂无模板。"}
                      </p>
                      {hasActiveFilter && (
                        <button type="button" className="button secondary" onClick={resetFilters}>
                          查看全部模板
                        </button>
                      )}
                    </div>
                  )}
                  <p className="template-manager-note">
                    支持将 .json 模板文件直接拖入窗口导入；官方更新自动保留本机修改与个人模板。
                  </p>
                </div>
              </section>

              <aside className="template-detail-pane" aria-label="模板详情与预览">
                {selectedTemplate ? (
                  <div className="template-detail-scroll">
                    <div className="template-detail-header">
                      <div className="template-detail-title-row">
                        <h3>{selectedTemplate.name}</h3>
                        <button
                          type="button"
                          className={`icon-button quiet${favSet.has(selectedTemplate.id) ? " is-favorited" : ""}`}
                          aria-pressed={favSet.has(selectedTemplate.id)}
                          aria-label={favSet.has(selectedTemplate.id) ? "取消收藏当前模板" : "收藏当前模板"}
                          title={favSet.has(selectedTemplate.id) ? "取消收藏" : "收藏模板"}
                          onClick={() => handleToggleFavorite(selectedTemplate.id)}
                        >
                          <Star weight={favSet.has(selectedTemplate.id) ? "fill" : "regular"} />
                        </button>
                      </div>
                      <div className="template-detail-badges">
                        <span className="template-tag-chip">
                          {sourceDisplayName(selectedTemplate, sourceList)}
                        </span>
                        <span className="template-tag-chip">{categoryLabel(selectedCategory)}</span>
                        {selectedTemplate.id === defaultTemplateId && (
                          <span className="template-inline-pill">新照片默认</span>
                        )}
                        {selectedTemplate.id === activeTemplateId && (
                          <span className="template-inline-pill">当前使用</span>
                        )}
                      </div>
                    </div>

                    <div className="template-detail-stage">
                      <button
                        className="template-detail-canvas"
                        type="button"
                        aria-label="放大模板预览"
                        title="放大模板预览"
                        onClick={() => setExpandedPreview(true)}
                      >
                        <TemplatePreview
                          template={selectedTemplate}
                          photo={inspectorPreviewPhoto}
                          orientation={previewOrientation}
                          maxSize={840}
                        />
                        <MagnifyingGlassPlus aria-hidden="true" />
                      </button>
                      <div className="template-preview-controls">
                        <div className="template-orient-toggle" role="group" aria-label="预览方向">
                          <button
                            type="button"
                            aria-pressed={previewOrientation === "auto"}
                            onClick={() => setPreviewOrientation("auto")}
                          >
                            自动
                          </button>
                          <button
                            type="button"
                            aria-pressed={previewOrientation === "landscape"}
                            disabled={!selectedTemplate.layouts.landscape}
                            title={selectedTemplate.layouts.landscape ? "预览横图布局" : "该模板暂未配置横图布局"}
                            onClick={() => setPreviewOrientation("landscape")}
                          >
                            横图
                          </button>
                          <button
                            type="button"
                            aria-pressed={previewOrientation === "portrait"}
                            disabled={!selectedTemplate.layouts.portrait}
                            title={selectedTemplate.layouts.portrait ? "预览竖图布局" : "该模板暂未配置竖图布局"}
                            onClick={() => setPreviewOrientation("portrait")}
                          >
                            竖图
                          </button>
                        </div>
                        <SelectControl
                          aria-label="预览样片"
                          value={previewSample}
                          onChange={(event) => setPreviewSample(event.currentTarget.value as PreviewSampleMode)}
                        >
                          {photo && <option value="current">当前照片</option>}
                          <option value="standard">标准样片</option>
                          <option value="dark">暗景样片</option>
                          <option value="no-exif">无 EXIF</option>
                        </SelectControl>
                      </div>
                    </div>

                    <div className="template-detail-actions">
                      {photo && onApply && (
                        <div className="template-detail-apply-row">
                          <button
                            className="button primary"
                            type="button"
                            onClick={() => {
                              onApply(selectedTemplate);
                              onClose();
                            }}
                          >
                            套用到当前照片
                          </button>
                          {onApplyPartial && (
                            <div className="template-detail-partial-row" role="group" aria-label="局部套用模板">
                              <button
                                className="button secondary"
                                type="button"
                                title="仅应用该模板的相框外观、留白和内细边，保留当前照片的水印文字"
                                onClick={() => {
                                  onApplyPartial(selectedTemplate, "frame");
                                  onClose();
                                }}
                              >
                                仅套用相框
                              </button>
                              <button
                                className="button secondary"
                                type="button"
                                title="仅应用该模板的水印文字与装饰图形，保留当前照片的相框外观"
                                onClick={() => {
                                  onApplyPartial(selectedTemplate, "layers");
                                  onClose();
                                }}
                              >
                                仅套用水印
                              </button>
                            </div>
                          )}
                          {selectedPhotoCount > 0 && onBatch && (
                            <button
                              className="button secondary"
                              type="button"
                              onClick={() => {
                                onBatch(selectedTemplate);
                                onClose();
                              }}
                            >
                              套用到已勾选 {selectedPhotoCount} 张
                            </button>
                          )}
                        </div>
                      )}
                      <div className="template-detail-util-grid">
                        {onSetDefault && (
                          <button
                            className="button secondary"
                            type="button"
                            disabled={selectedTemplate.id === defaultTemplateId}
                            onClick={() => {
                              onSetDefault(selectedTemplate.id);
                              flashNotice(`已将“${selectedTemplate.name}”设为新照片默认模板`);
                            }}
                          >
                            <Check aria-hidden="true" />
                            {selectedTemplate.id === defaultTemplateId ? "已为默认" : "设为默认"}
                          </button>
                        )}
                        <button
                          className="button secondary"
                          type="button"
                          onClick={() => copy(selectedTemplate.id)}
                        >
                          <Copy aria-hidden="true" />
                          复制副本
                        </button>
                        <button
                          className="button secondary"
                          type="button"
                          onClick={() => void exportSingleTemplate(selectedTemplate)}
                        >
                          <Export aria-hidden="true" />
                          导出模板
                        </button>
                        {!selectedTemplate.sourceId ? (
                          <button
                            className={`button secondary${selectedTemplate.builtIn ? "" : " is-danger"}`}
                            type="button"
                            aria-label={`${selectedTemplate.builtIn ? "重置" : "删除"} ${selectedTemplate.name}`}
                            onClick={() =>
                              setPendingAction({
                                id: selectedTemplate.id,
                                type: selectedTemplate.builtIn ? "reset" : "delete",
                              })
                            }
                          >
                            {selectedTemplate.builtIn ? (
                              <ArrowCounterClockwise aria-hidden="true" />
                            ) : (
                              <Trash aria-hidden="true" />
                            )}
                            {selectedTemplate.builtIn ? "重置原版" : "删除模板"}
                          </button>
                        ) : sources ? (
                          <button
                            className="button secondary"
                            type="button"
                            onClick={() => setShowSources(true)}
                          >
                            <Globe aria-hidden="true" />
                            管理来源
                          </button>
                        ) : null}
                      </div>
                    </div>

                    {selectedUpstream.length > 0 && selectedLatest && (
                      <details className="template-upstream" open>
                        <summary>官方新版有 {selectedUpstream.length} 项变化，本机修改已保留</summary>
                        <TemplatePreview template={selectedLatest} photo={photo} />
                        <TemplateChanges changes={selectedUpstream} localLabel="官方新版" />
                        <p>点击上方“重置原版”可切换为最新官方样式。</p>
                      </details>
                    )}

                    {selectedChanges.length > 0 && (
                      <div className="template-detail-section">
                        <h4>本机修改记录</h4>
                        <TemplateChanges changes={selectedChanges} />
                      </div>
                    )}

                    {selectedStats && (
                      <div className="template-detail-section">
                        <h4>排版规格</h4>
                        <dl className="template-specs-grid">
                          <div>
                            <dt>方向支持</dt>
                            <dd>{selectedStats.orientations}</dd>
                          </div>
                          <div>
                            <dt>相框类型</dt>
                            <dd>{selectedStats.frameLabel}</dd>
                          </div>
                          <div>
                            <dt>可见水印</dt>
                            <dd>{selectedStats.visibleLayers} 个图层</dd>
                          </div>
                          <div>
                            <dt>画布比例</dt>
                            <dd>{selectedStats.hasRatio ? "固定比例" : "跟随照片"}</dd>
                          </div>
                        </dl>
                        {!selectedTemplate.sourceId && onDeriveOrientation && (() => {
                          const missingPortrait = !!selectedTemplate.layouts.landscape && !selectedTemplate.layouts.portrait;
                          const missingLandscape = !selectedTemplate.layouts.landscape && !!selectedTemplate.layouts.portrait;
                          if (!missingPortrait && !missingLandscape) return null;
                          const target: "landscape" | "portrait" = missingPortrait ? "portrait" : "landscape";
                          return (
                            <div className="template-derive-row">
                              <button
                                className="button secondary"
                                type="button"
                                onClick={() => {
                                  onDeriveOrientation(selectedTemplate.id, target);
                                  flashNotice(`已根据现有方向自动派生${target === "portrait" ? "竖图" : "横图"}布局`);
                                }}
                              >
                                自动派生{target === "portrait" ? "竖图" : "横图"}布局
                              </button>
                            </div>
                          );
                        })()}
                      </div>
                    )}

                    <div className="template-detail-section">
                      <h4>信息与分类</h4>
                      {selectedTemplate.sourceId && (
                        <p className="template-source-readonly-hint">
                          {`来自外部模板源「${sourceDisplayName(selectedTemplate, sourceList)}」，同步时自动更新；点击上方「复制副本」可转为我的模板自由编辑。`}
                        </p>
                      )}
                      {onUpdateMeta && !selectedTemplate.sourceId ? (
                        <>
                          <label className="template-meta-field">
                            <span>风格分类</span>
                            <SelectControl
                              aria-label="模板风格分类"
                              value={selectedCategory}
                              onChange={(event) =>
                                onUpdateMeta(selectedTemplate.id, {
                                  category: event.currentTarget.value as TemplateCategory,
                                })
                              }
                            >
                              {templateCategories.map((cat) => (
                                <option key={cat.id} value={cat.id}>
                                  {cat.label}
                                </option>
                              ))}
                            </SelectControl>
                          </label>
                          <label className="template-meta-field">
                            <span>模板说明</span>
                            <textarea
                              className="template-desc-input"
                              aria-label="模板说明"
                              maxLength={maxTemplateDescriptionLength}
                              placeholder="添加适用场景或视觉特点…"
                              value={descDraft}
                              onChange={(event) => setDescDraft(event.currentTarget.value)}
                              onBlur={commitDescription}
                              onKeyDown={(event) => {
                                if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                                  event.preventDefault();
                                  commitDescription();
                                }
                              }}
                            />
                          </label>
                        </>
                      ) : (
                        <p className="template-card-sub">{selectedTemplate.description || "暂无模板说明"}</p>
                      )}
                    </div>

                    <div className="template-detail-section">
                      <h4>标签</h4>
                      {!!selectedTemplate.tags?.length && (
                        <div className="template-tags-list">
                          {selectedTemplate.tags.map((tag) => (
                            <span key={tag} className="template-tag-editable">
                              <span>{tag}</span>
                              {onUpdateMeta && !selectedTemplate.sourceId && (
                                <button
                                  type="button"
                                  aria-label={`移除标签 ${tag}`}
                                  onClick={() => removeTag(tag)}
                                >
                                  <X />
                                </button>
                              )}
                            </span>
                          ))}
                        </div>
                      )}
                      {onUpdateMeta && !selectedTemplate.sourceId && (
                        <>
                          <div className="template-tag-input-row">
                            <input
                              type="text"
                              className="text-input"
                              aria-label="添加模板标签"
                              maxLength={maxTemplateTagLength}
                              placeholder="输入标签后回车添加"
                              value={tagDraft}
                              onChange={(event) => setTagDraft(event.currentTarget.value)}
                              onKeyDown={(event) => {
                                if (event.nativeEvent.isComposing) return;
                                if (event.key === "Enter") {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  addTag(tagDraft);
                                }
                              }}
                            />
                            <button
                              type="button"
                              className="button secondary"
                              disabled={!tagDraft.trim()}
                              onClick={() => addTag(tagDraft)}
                            >
                              <Plus aria-hidden="true" />
                              添加
                            </button>
                          </div>
                          {availableTagSuggestions.length > 0 && (
                            <div className="template-tag-suggestions" aria-label="推荐标签">
                              {availableTagSuggestions.map((tag) => (
                                <button key={tag} type="button" onClick={() => addTag(tag)}>
                                  + {tag}
                                </button>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    {selectedFonts.length > 0 && (
                      <div className="template-detail-section">
                        <h4>依赖字体</h4>
                        <div className="template-font-list">
                          {selectedFonts.map((font) => {
                            const missing = font.startsWith("YingkuangFont") && !availableFonts.has(font);
                            return (
                              <span
                                key={font}
                                className={`template-font-pill${missing ? " is-missing" : ""}`}
                                title={missing ? "缺少自定义字体，请在水印面板重新导入原字体文件" : font}
                              >
                                {missing && <WarningCircle aria-hidden="true" />}
                                {missing ? "缺少自定义字体" : font}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="template-empty-state">
                    <p>选择左侧模板查看大尺寸预览与详细设置。</p>
                  </div>
                )}
              </aside>
            </div>
          )}

          {draggingFile && (
            <div className="template-drop-overlay" role="status">
              <div>
                <UploadSimple aria-hidden="true" />
                <strong>松开导入模板文件</strong>
                <span>支持映框模板备份与单模板分享 JSON</span>
              </div>
            </div>
          )}

          {expandedPreview && selectedTemplate && (
            <Modal className="template-expanded-preview" onClose={() => setExpandedPreview(false)}>
              <section role="dialog" aria-modal="true" aria-label="模板大图预览">
                <header>
                  <strong>{selectedTemplate.name}</strong>
                  <button
                    type="button"
                    className="icon-button quiet"
                    aria-label="关闭大图预览"
                    data-modal-initial
                    onClick={() => setExpandedPreview(false)}
                  >
                    <X aria-hidden="true" />
                  </button>
                </header>
                <TemplatePreview
                  template={selectedTemplate}
                  photo={inspectorPreviewPhoto}
                  orientation={previewOrientation}
                  maxSize={1800}
                />
              </section>
            </Modal>
          )}

          {confirmRollback && (
            <Modal className="template-confirm" onClose={() => setConfirmRollback(false)}>
              <div role="alertdialog" aria-modal="true" aria-labelledby="template-rollback-title">
                <strong id="template-rollback-title">恢复上一版官方模板？</strong>
                <p>恢复到 {updates.previousVersion}，个人模板、本机修改和已编辑照片会保留。</p>
                <div>
                  <button
                    className="button secondary"
                    type="button"
                    data-modal-initial
                    onClick={() => setConfirmRollback(false)}
                  >
                    取消
                  </button>
                  <button
                    className="button primary"
                    type="button"
                    onClick={() => {
                      setConfirmRollback(false);
                      void updates.rollback();
                    }}
                  >
                    确认恢复
                  </button>
                </div>
              </div>
            </Modal>
          )}

          {pendingAction && (
            <Modal className="template-confirm" onClose={() => setPendingAction(null)}>
              <div role="alertdialog" aria-modal="true" aria-labelledby="template-confirm-title">
                <strong id="template-confirm-title">
                  {pendingAction.type === "reset" ? "重置内置模板？" : "删除自定义模板？"}
                </strong>
                <p>
                  {pendingAction.type === "reset"
                    ? "模板会恢复官方原版样式；已套用到照片的单独调整不会改变。"
                    : "模板将从模板库移除；已套用到照片的内容仍保留。"}
                </p>
                <div>
                  <button
                    className="button secondary"
                    type="button"
                    data-modal-initial
                    onClick={() => setPendingAction(null)}
                  >
                    取消
                  </button>
                  <button
                    className="button primary"
                    type="button"
                    onClick={() => {
                      if (pendingAction.type === "reset") onReset(pendingAction.id);
                      else onDelete(pendingAction.id);
                      setPendingAction(null);
                    }}
                  >
                    确认
                  </button>
                </div>
              </div>
            </Modal>
          )}
        </section>
      </Modal>
    </TemplatePreviewScope>
  );
}
