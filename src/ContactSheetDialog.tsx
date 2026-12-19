import { minimumDotDiameter } from "./export-workflow";
import { pixelLabel, pixelDetail } from "./pixels";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import {
  ArrowCounterClockwise,
  ArrowClockwise,
  CaretLeft,
  CaretRight,
  FolderOpen,
  Images,
  PencilSimple,
  X,
  Eye,
  Plus,
  SidebarSimple,
  FloppyDisk,
} from "@phosphor-icons/react";
import { Modal } from "./Modal";
import { SelectControl } from "./SelectControl";
import { SliderRow } from "./EditorControls";
import { OutputPath } from "./workspace/OutputPath";
import { useSheetChange } from "./collage/useSheetChange";
import { ContactSheetPreview } from "./ContactSheetPreview";
import { contactSheetIssue, type ContactSheetLayout } from "./contact-sheet";
import type { CollageMemory } from "./collage/memory";
import { readCollage, type DraftLibrary, type DraftEntry } from "./collage/library";
import { useDrafts } from "./collage/useDrafts";
import { BatchDrafts, DraftShelf, DraftDialogs } from "./collage/DraftShelf";
import { presetLayout } from "./collage/presets";
import { planSheet } from "./collage/source-layout";
import {
  captionHeight,
  fitting,
  cellSizeIssue,
  clampUnit,
  isPrintableMark,
  orderedPhotos,
  pageCapacity,
  pageCells,
  panPlacement,
  photoBounds,
  sheetSignature,
  swapCells,
  type CollageDraft,
  type Composition,
  type Placement,
} from "./collage/geometry";
import { PhotoChooser } from "./collage/PhotoChooser";
import { MarkTools } from "./collage/MarkTools";
import { LayoutTools, PhotoTools } from "./collage/LayoutTools";
import { calculateGeometry } from "./editor-model";
import { contactSheetDocument } from "./contact-sheet";
import type { ReviewRange, ReviewSets } from "./photo-scope";
import type { EditorDocument } from "./types";
import type { Keymap } from "./ui-preferences";
import "./styles/collage.css";
import "./styles/drafts.css";

type Props = {
  sets: ReviewSets;
  scopeLabel: string;
  documents: Record<string, EditorDocument>;
  missing: number;
  directory: string;
  format: "jpeg" | "png";
  quality: number;
  collision?: "number" | "skip";
  textScale?: number;
  keymap?: Keymap;
  initial?: CollageMemory;
  onKeep?: (value: CollageMemory | undefined) => void;
  library: DraftLibrary;
  onLibrary: (library: DraftLibrary) => void;
  flush: RefObject<(() => boolean) | undefined>;
  onExportDrafts: (entries: DraftEntry[]) => Promise<void>;
  saving: boolean;
  saveError?: string;
  onProfile?: () => void;
  onDirectory: () => void | Promise<void>;
  onFormat: (format: "jpeg" | "png") => void;
  onQuality: (quality: number) => void;
  onPreview: (
    layout: ContactSheetLayout,
    range: ReviewRange,
    page: number,
    edit: Composition,
  ) => Promise<string>;
  onExport: (layout: ContactSheetLayout, range: ReviewRange, edit: Composition) => Promise<void>;
  onClose: () => void;
};
const tools = [
  ["layout", "布局"],
  ["photo", "照片"],
  ["marks", "水印"],
  ["output", "导出"],
] as const;
type Tool = (typeof tools)[number][0];

export function ContactSheetDialog(props: Props) {
  const {
    sets,
    scopeLabel,
    documents,
    missing,
    directory,
    format,
    quality,
    onDirectory,
    onFormat,
    onQuality,
    onPreview,
    onExport,
    onClose,
  } = props;
  const desk = useDrafts(props);
  const { history } = desk;
  const [batch, setBatch] = useState(false);
  const [exchange, setExchange] = useState<{ width: number; height: number; to: number }>();
  const [replacement, setReplacement] = useState<DraftEntry>();
  const draft = history.value,
    { layout: authored, range, ids, placements, marks } = draft;
  const [tab, setTab] = useState<Tool>("layout"),
    [position, setPosition] = useState(0),
    [markId, setMarkId] = useState(""),
    [picking, setPicking] = useState<"edit" | "create" | "repair">();
  const [busy, setBusy] = useState<"preview" | "export" | "directory">(),
    [error, setError] = useState("");
  const [preview, setPreview] = useState<{
    url: string;
    draft: CollageDraft;
    page: number;
    documents: Props["documents"];
    signature?: string;
    dotDiameter: number;
  }>();
  const latest = useRef(draft);
  latest.current = draft;
  const stage = useRef<HTMLDivElement>(null),
    panel = useRef<HTMLFieldSetElement>(null);
  const sheets = useSheetChange(stage);
  const { all: photos, selected, filtered } = sets;
  const included = useMemo(() => orderedPhotos(sets, range, ids), [sets, range, ids]);
  const plan = useMemo(() => planSheet(authored, included, documents), [authored, included, documents]);
  const { layout } = plan;
  const count = included.length;
  const layoutIssue = plan.issue || contactSheetIssue(layout);
  const capacity = layoutIssue ? 1 : pageCapacity(layout);
  const pages = layoutIssue ? 0 : Math.ceil(count / capacity);
  const current = Math.min(Math.max(0, position), Math.max(count - 1, 0));
  const page = Math.floor(current / capacity),
    startIndex = page * capacity;
  const pagePhotos = useMemo(
    () => included.slice(startIndex, startIndex + capacity),
    [included, startIndex, capacity],
  );
  const cells = layoutIssue
    ? []
    : plan.boxes
      ? plan.boxes.map((box, i) => ({ ...box, ...fitting(layout, placements[pagePhotos[i].id]) }))
      : pageCells(
          layout,
          pagePhotos.map((photo) => placements[photo.id]),
        );
  const issue = layoutIssue || cellSizeIssue(cells, captionHeight(layout));
  const cell = cells[current - startIndex],
    photo = included[current];
  const mark = marks.find((item) => item.id === markId) ?? marks[marks.length - 1];
  const profile = photos[0]?.profile,
    signature = sheetSignature(photos);
  const dotDiameter = minimumDotDiameter({ format, quality });
  const clean =
    preview &&
    draft === preview.draft &&
    page === preview.page &&
    documents === preview.documents &&
    dotDiameter === preview.dotDiameter &&
    signature === preview.signature;
  const qualityIssue =
    format === "jpeg" && (!Number.isInteger(quality) || quality < 1 || quality > 100)
      ? "JPEG 质量须为 1–100 的整数"
      : "";
  const blocked = busy === "export" || busy === "directory";
  const markCount = marks.filter(isPrintableMark).length;
  const missingMark = marks.some((item) => item.visible && item.source === "signatureImage" && !signature);
  const disabled = !!busy || !!issue || !count || count > 10000 || missingMark;
  const outside = useMemo(() => {
    if (!filtered) return 0;
    const visible = new Set(filtered.map((p) => p.id));
    return included.filter((p) => !visible.has(p.id)).length;
  }, [filtered, included]);

  useEffect(() => {
    setError("");
    setPreview(undefined);
  }, [draft, page]);
  // Restore where the photographer was working, without persisting UI state
  // in a composition, or carrying one draft's undo history into another.
  const visits = useRef(new Map<string, { tab: Tool; position: number; markId: string; scroll: number }>());
  const restoreScroll = useRef<number | undefined>(undefined);
  const previousTab = useRef(tab);
  useLayoutEffect(() => {
    if (panel.current && (previousTab.current !== tab || restoreScroll.current !== undefined)) {
      panel.current.scrollTop = restoreScroll.current ?? 0;
    }
    previousTab.current = tab;
    restoreScroll.current = undefined;
  });
  function close() {
    if (busy) return;
    if (!desk.finish()) {
      desk.setDiscard(true);
      return;
    }
    onClose();
  }
  function dismiss() {
    // Native WebKit can drop focus when the clicked preview button is
    // disabled for rendering. Esc then goes to Modal's document handler.
    if (clean) {
      setPreview(undefined);
      stage.current?.focus({ preventScroll: true });
      return;
    }
    close();
  }
  function opened(direction = 0, id?: string) {
    sheets.prepare(direction);
    if (desk.active)
      visits.current.set(desk.active.id, {
        tab,
        position: current,
        markId,
        scroll: panel.current?.scrollTop ?? 0,
      });
    const visit = id ? visits.current.get(id) : undefined;
    restoreScroll.current = visit?.scroll ?? 0;
    setPosition(visit?.position ?? 0);
    setMarkId(visit?.markId ?? "");
    setPreview(undefined);
    setTab(visit?.tab ?? "layout");
    setError("");
    requestAnimationFrame(() => {
      if (
        !stage.current?.closest("[inert]") &&
        !stage.current?.closest(".contact-sheet-dialog")?.querySelector(".draft-open:focus")
      ) {
        stage.current?.focus({ preventScroll: true });
      }
    });
  }
  function newSheet() {
    if (photos.length && desk.finish()) setPicking("create");
  }
  async function runBatch() {
    if (busy || !desk.selected.length || !desk.finish()) return;
    setBusy("export");
    setError("");
    try {
      await props.onExportDrafts(desk.selected);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(undefined);
    }
  }
  function changeTab(next: Tool) {
    if (blocked) return;
    if (next !== "output") setPreview(undefined);
    setTab(next);
  }
  function chooseOrder(nextRange: ReviewRange, order?: string[]) {
    const n = orderedPhotos(sets, nextRange, order).length;
    const responsive =
      authored.pattern && authored.pattern !== "grid"
        ? authored.pattern
        : count > 36 && n <= 36
          ? "auto"
          : undefined;
    history.update({
      range: nextRange,
      ids: order,
      layout: responsive ? { ...authored, ...presetLayout(responsive, n) } : authored,
    });
    setPosition(0);
  }
  function choose(index: number) {
    if (index < 0 || index >= count) return;
    setPosition(index);
    changeTab("photo");
  }
  function move(index: number, next: Placement) {
    const item = included[index];
    if (!item) return;
    const { x, y, fit, zoom } = next;
    const previous = history.latest().placements[item.id];
    if (previous && x === previous.x && y === previous.y && zoom === previous.zoom && fit === previous.fit)
      return;
    history.update({ placements: { ...history.latest().placements, [item.id]: { x, y, fit, zoom } } });
  }
  function swap(from: number, to: number) {
    if (to < 0 || to >= count || from === to) return;
    if (authored.sourceLayout) {
      const next = planSheet(authored, swapCells(included, from, to), documents);
      if (next.issue) {
        setError(`无法交换照片。${next.issue}`);
        return;
      }
    }
    history.update({
      ids: swapCells(
        included.map((p) => p.id),
        from,
        to,
      ),
    });
    choose(to);
  }
  function pickMark(id: string) {
    changeTab("marks");
    setMarkId(id);
  }
  function moveMark(id: string, x: number, y: number) {
    history.update({ marks: history.latest().marks.map((m) => (m.id === id ? { ...m, x, y } : m)) });
  }
  function travel(redo: boolean) {
    const before = history.latest();
    history.travel(redo);
    const next = history.latest();
    if (!photo || before === next || (before.ids === next.ids && before.range === next.range)) return;
    const nextPhotos = orderedPhotos(sets, next.range, next.ids);
    const index = nextPhotos.findIndex((p) => p.id === photo.id);
    // Undo a swap without suddenly selecting the other photograph.
    setPosition(index < 0 ? Math.min(current, Math.max(0, nextPhotos.length - 1)) : index);
  }
  function turnPage(next: number) {
    const destination = Math.max(0, Math.min(pages - 1, next));
    if (page !== destination) sheets.prepare(destination - page);
    setPosition(destination * capacity);
    setError("");
  }
  async function chooseDirectory() {
    setBusy("directory");
    if (!batch) setTab("output");
    setError("");
    try {
      await onDirectory();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(undefined);
    }
  }
  async function run(exporting: boolean) {
    if (disabled) return;
    if (exporting && !directory) {
      await chooseDirectory();
      return;
    }
    setBusy(exporting ? "export" : "preview");
    setError("");
    try {
      if (exporting) {
        if (!desk.finish(true)) return;
        await onExport(layout, range, draft);
      } else {
        const url = await onPreview(layout, range, page, draft);
        if (draft === latest.current) {
          setPreview({ url, draft, page, documents, signature, dotDiameter });
          stage.current?.focus({ preventScroll: true });
        }
      }
    } catch (cause) {
      if (exporting || draft === latest.current) setError(String(cause));
    } finally {
      setBusy(undefined);
    }
  }
  function keys(e: KeyboardEvent<HTMLElement>) {
    if (e.nativeEvent.isComposing || e.defaultPrevented || blocked) return;
    const key = e.key.toLowerCase(),
      command = e.ctrlKey || e.metaKey;
    if (command && !e.altKey && !e.shiftKey && (key === "s" || key === "n")) {
      e.preventDefault();
      e.stopPropagation();
      if (!busy && !e.repeat) {
        if (key === "s") desk.save();
        else newSheet();
      }
      return;
    }
    if (
      e.target instanceof Element &&
      e.target.closest("input:not([type=range]),textarea,select,[role=combobox],[contenteditable=true]")
    )
      return;
    if (command && (key === "z" || key === "y" || (props.keymap === "vim" && key === "r"))) {
      e.preventDefault();
      e.stopPropagation();
      travel(key !== "z" || e.shiftKey);
      return;
    }
    if (command && key === "e") {
      e.preventDefault();
      e.stopPropagation();
      changeTab("output");
      return;
    }
    if (e.key === "Escape" && clean) {
      e.preventDefault();
      e.stopPropagation();
      setPreview(undefined);
      return;
    }
    if (e.target !== stage.current || !count || issue || command) return;
    if (props.keymap === "vim" && key === "u") {
      e.preventDefault();
      travel(false);
      return;
    }
    if (["Home", "End", "PageDown", "PageUp"].includes(e.key)) {
      e.preventDefault();
      turnPage(
        e.key === "Home" ? 0 : e.key === "End" ? pages - 1 : e.key === "PageDown" ? page + 1 : page - 1,
      );
      return;
    }
    if (key === "[" || key === "]") {
      e.preventDefault();
      choose(current + (key === "]" ? 1 : -1));
      return;
    }
    const direction =
      props.keymap === "vim"
        ? (({ h: "ArrowLeft", j: "ArrowDown", k: "ArrowUp", l: "ArrowRight" } as Record<string, string>)[
            key
          ] ?? e.key)
        : e.key;
    const dx = Number(direction === "ArrowRight") - Number(direction === "ArrowLeft"),
      dy = Number(direction === "ArrowDown") - Number(direction === "ArrowUp");
    if (!dx && !dy) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.altKey) {
      swap(current, current + dx + dy);
      return;
    }
    const step = e.shiftKey ? 10 : 1;
    if (tab === "marks" && mark) {
      moveMark(
        mark.id,
        clampUnit(mark.x + (dx * step) / layout.width),
        clampUnit(mark.y + (dy * step) / layout.height),
      );
    } else if (tab === "photo") {
      const bounds = photoBounds(
        cell,
        captionHeight(layout),
        calculateGeometry(photo, contactSheetDocument(documents[photo.id], layout.useTemplate)),
      );
      move(current, panPlacement(cell, bounds, dx * step, dy * step));
    } else if (pages > 1) turnPage(page + dx + dy);
    else choose(current + dx + dy);
  }
  const alert =
    issue ||
    qualityIssue ||
    (count > 10000 ? "一次最多处理 10000 张照片" : "") ||
    (missingMark ? "请设置图片签名，或关闭对应的水印图层" : "") ||
    error;

  return (
    <>
      <Modal onClose={busy ? undefined : dismiss}>
        <section
          className="contact-sheet-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="contact-sheet-title"
          onKeyDown={keys}
        >
          <header className="contact-sheet-header">
            <button
              type="button"
              aria-label="拼图草稿列表"
              title="查看草稿、复制或统一导出"
              aria-expanded={desk.open}
              className="button shelf-toggle"
              onClick={() => desk.setOpen(!desk.open)}
            >
              <SidebarSimple />
              草稿 {desk.entries.length}
            </button>
            <button
              type="button"
              className="button sheet-new"
              title="新建拼图 (Ctrl/⌘ + N)"
              aria-label="新建拼图"
              disabled={!!busy || !photos.length}
              onClick={newSheet}
            >
              <Plus />
              新建
            </button>
            <h2 id="contact-sheet-title">
              <span className="sr-only">拼图 · </span>
              {desk.active ? (
                <button
                  type="button"
                  className="draft-title"
                  title={`重命名 ${desk.active.name} (Ctrl/⌘ + S)`}
                  disabled={!!busy}
                  onClick={() => desk.setNaming(true)}
                >
                  <span>{desk.active.name}</span>
                  <PencilSimple aria-hidden />
                </button>
              ) : (
                "新拼图"
              )}
            </h2>
            <SelectControl
              aria-label="拼图照片范围"
              value={ids ? "custom" : range}
              disabled={!!busy}
              onChange={(event) => {
                const value = event.currentTarget.value;
                if (value !== "custom") chooseOrder(value as ReviewRange);
              }}
            >
              {ids && <option value="custom" disabled>{`自选 ${count} 张`}</option>}
              <option value="selected" disabled={!selected.length}>{`已勾选 ${selected.length} 张`}</option>
              <option value="all">{`全部 ${photos.length} 张照片`}</option>
              {filtered && (
                <option
                  value="filtered"
                  disabled={!filtered.length}
                >{`${scopeLabel} ${filtered.length} 张`}</option>
              )}
            </SelectControl>
            <button
              type="button"
              className="button secondary"
              disabled={!!busy || !photos.length}
              onClick={() => setPicking("edit")}
            >
              <Images />
              选择照片
            </button>
            {desk.previous && (
              <button
                type="button"
                disabled={!!busy}
                className="button secondary resume-collage"
                onClick={() => {
                  if (desk.previous && desk.edit(desk.previous)) opened(0, desk.previous.id);
                }}
              >
                继续上次拼图
              </button>
            )}
            {outside > 0 && <span className="outside">含筛选外 {outside} 张</span>}
            <div className="collage-history">
              <button
                type="button"
                className="icon-button"
                aria-label="撤销拼图操作"
                title="撤销拼图操作"
                disabled={blocked || !history.canUndo}
                onClick={() => travel(false)}
              >
                <ArrowCounterClockwise />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label="重做拼图操作"
                title="重做拼图操作"
                disabled={blocked || !history.canRedo}
                onClick={() => travel(true)}
              >
                <ArrowClockwise />
              </button>
            </div>
            <button
              className="icon-button"
              type="button"
              aria-label="关闭拼图窗口"
              disabled={!!busy}
              onClick={close}
            >
              <X />
            </button>
          </header>
          <div className={`contact-sheet-body${desk.open ? " has-drafts" : ""}`}>
            {desk.open && (
              <DraftShelf
                desk={desk}
                documents={documents}
                disabled={!!busy}
                onOpened={opened}
                onBatch={() => {
                  if (desk.finish()) {
                    setError("");
                    setBatch(true);
                  }
                }}
              />
            )}
            <div className="contact-preview-workspace">
              <div
                className="contact-sheet-stage"
                ref={stage}
                role="group"
                aria-label="拼图画布"
                data-modal-initial
                tabIndex={0}
                aria-busy={busy === "preview"}
              >
                {issue || !count ? (
                  <div className="contact-preview-empty">
                    <strong>{count ? "请调整布局" : "请选择照片"}</strong>
                    <p>
                      {!photos.length
                        ? "请先返回工作区添加照片或重新定位原片。"
                        : issue || "点击顶部的「选择照片」，从当前批次中选片。"}
                    </p>
                  </div>
                ) : clean ? (
                  <figure className="contact-sheet-preview">
                    <img src={preview.url} alt={`第 ${page + 1} 页拼图高清预览`} />
                  </figure>
                ) : (
                  <ContactSheetPreview
                    dotDiameter={dotDiameter}
                    live={history.live}
                    onReady={sheets.ready}
                    onExchangePreview={setExchange}
                    layout={layout}
                    photos={pagePhotos}
                    documents={documents}
                    startIndex={startIndex}
                    interaction={{
                      selected: tab === "photo" ? current - startIndex : -1,
                      markId: tab === "marks" ? mark?.id : undefined,
                      marks,
                      signature,
                      cells,
                      begin: history.begin,
                      cancel: history.cancel,
                      end: history.end,
                      choose: (i) => choose(startIndex + i),
                      move: (i, next) => move(startIndex + i, next),
                      swap: (from, to) => swap(startIndex + from, startIndex + to),
                      selectMark: pickMark,
                      moveMark,
                    }}
                  />
                )}
                {busy === "preview" && (
                  <p className="contact-preview-message" role="status">
                    正在生成第 {page + 1} 页高清预览…
                  </p>
                )}
              </div>
              <div className="contact-preview-bottom">
                <span role="status">
                  {count} 张照片 · {pages} 页
                </span>
                {pages > 1 && (
                  <div className="contact-page-navigation">
                    <button
                      className="icon-button"
                      type="button"
                      aria-label="上一页拼图"
                      disabled={!page || !!busy}
                      onClick={() => turnPage(page - 1)}
                    >
                      <CaretLeft />
                    </button>
                    <span aria-live="polite">
                      {page + 1} / {pages}
                    </span>
                    <button
                      className="icon-button"
                      type="button"
                      aria-label="下一页拼图"
                      disabled={page >= pages - 1 || !!busy}
                      onClick={() => turnPage(page + 1)}
                    >
                      <CaretRight />
                    </button>
                  </div>
                )}
                <div className="collage-proof-actions">
                  {clean && (
                    <button type="button" className="button secondary" onClick={() => setPreview(undefined)}>
                      返回调整
                    </button>
                  )}
                  <button
                    type="button"
                    className="button secondary"
                    disabled={disabled}
                    onClick={() => void run(false)}
                  >
                    <Eye />
                    {busy === "preview" ? "正在生成…" : "高清预览此页"}
                  </button>
                </div>
              </div>
            </div>
            <aside className="contact-settings" aria-label="拼图设置">
              <div
                className="contact-settings-tabs"
                role="tablist"
                aria-label="拼图设置分类"
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || blocked) return;
                  const index = tools.findIndex(([key]) => key === tab);
                  const next =
                    event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? tools.length - 1
                        : event.key === "ArrowRight"
                          ? (index + 1) % tools.length
                          : event.key === "ArrowLeft"
                            ? (index + tools.length - 1) % tools.length
                            : null;
                  if (next !== null) {
                    event.preventDefault();
                    event.stopPropagation();
                    changeTab(tools[next][0]);
                    event.currentTarget.querySelectorAll("button")[next]?.focus();
                  }
                }}
              >
                {tools.map(([key, label]) => (
                  <button
                    id={`contact-tab-${key}`}
                    type="button"
                    role="tab"
                    aria-selected={tab === key}
                    aria-controls={`contact-panel-${key}`}
                    tabIndex={tab === key ? 0 : -1}
                    key={key}
                    disabled={blocked}
                    onClick={() => changeTab(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <fieldset ref={panel} className="contact-settings-scroll" disabled={blocked || !photos.length}>
                <div
                  id="contact-panel-layout"
                  className="contact-settings-page"
                  role="tabpanel"
                  aria-labelledby="contact-tab-layout"
                  hidden={tab !== "layout"}
                >
                  <LayoutTools
                    plan={plan}
                    beforePhotoStyleChange={() => sheets.prepare()}
                    count={count}
                    history={history}
                    chooseStyle={(grid) => {
                      history.update({ layout: { ...authored, ...grid } });
                    }}
                  />
                </div>
                <div
                  id="contact-panel-photo"
                  className="contact-settings-page"
                  role="tabpanel"
                  aria-labelledby="contact-tab-photo"
                  hidden={tab !== "photo"}
                >
                  {cell && photo ? (
                    <PhotoTools
                      position={current}
                      total={count}
                      photo={photo}
                      place={cell}
                      useTemplate={!!layout.useTemplate}
                      history={history}
                      onMove={(next) => move(current, next)}
                      onSwap={(to) => swap(current, to)}
                      onReset={() => {
                        const next = { ...placements };
                        delete next[photo.id];
                        history.update({ placements: next });
                      }}
                    />
                  ) : (
                    <p className="field-hint">请先选择照片和布局。</p>
                  )}
                  <p className="field-hint">
                    在照片上拖动可调整位置。用 [ 和 ] 切换照片，Alt + 左右方向键交换顺序。
                  </p>
                </div>
                <div
                  id="contact-panel-marks"
                  className="contact-settings-page"
                  role="tabpanel"
                  aria-labelledby="contact-tab-marks"
                  hidden={tab !== "marks"}
                >
                  {tab === "marks" && (
                    <MarkTools
                      history={history}
                      profile={profile}
                      mark={mark}
                      onSelect={pickMark}
                      onProfile={props.onProfile}
                    />
                  )}
                </div>
                <div
                  id="contact-panel-output"
                  className="contact-settings-page"
                  role="tabpanel"
                  aria-labelledby="contact-tab-output"
                  hidden={tab !== "output"}
                >
                  <label className="field">
                    <span>输出格式</span>
                    <SelectControl
                      aria-label="拼图格式"
                      value={format}
                      onChange={(event) => onFormat(event.currentTarget.value as "jpeg" | "png")}
                    >
                      <option value="jpeg">JPEG</option>
                      <option value="png">PNG</option>
                    </SelectControl>
                  </label>
                  {format === "jpeg" && (
                    <SliderRow label="JPEG 质量" value={quality} min={1} max={100} onChange={onQuality} />
                  )}
                  <label className="field">
                    <span>输出目录</span>
                    <button
                      className="directory-picker"
                      type="button"
                      aria-label="选择拼图输出目录"
                      disabled={!!busy}
                      title={directory || undefined}
                      onClick={() => void chooseDirectory()}
                    >
                      <FolderOpen />
                      <OutputPath path={directory} placeholder="选择输出文件夹" />
                    </button>
                  </label>
                  <div className="contact-output-summary">
                    <strong>
                      {pages} 页成品 · {format.toUpperCase()}
                    </strong>
                    <span title={pixelDetail(layout)}>每页 {pixelLabel(layout)}</span>
                    <span>每页 {markCount} 个整图水印</span>
                    <span>不复制原片 EXIF 和 GPS</span>
                    <span>重名文件自动{props.collision === "skip" ? "跳过" : "编号"}，保留原片。</span>
                  </div>
                </div>
              </fieldset>
              {(alert || props.saveError || desk.message) && (
                <p className="contact-settings-error field-message" role="alert">
                  {props.saveError || alert || desk.message}
                </p>
              )}
              {!!missing && <p className="collage-missing">{missing} 张缺失原片未参与拼图。</p>}
            </aside>
          </div>
          <footer className="contact-sheet-footer">
            {!desk.active && (
              <button
                className="button secondary save-draft"
                type="button"
                title="暂存并命名 (Ctrl/⌘ + S)"
                disabled={!!busy || !!issue || !count}
                onClick={desk.save}
              >
                <FloppyDisk />
                暂存拼图
              </button>
            )}
            <small
              className="draft-status"
              role="status"
              title="工作区自动保留草稿。保存项目时会一并写入项目文件。"
            >
              {desk.active && <FloppyDisk aria-hidden />}
              {props.saveError
                ? "暂存失败"
                : props.saving
                  ? "正在暂存…"
                  : desk.changed
                    ? "正在编辑"
                    : desk.active
                      ? "已暂存至工作区"
                      : "更改后自动暂存"}
            </small>
            <span className="collage-hint">
              {exchange
                ? `第 ${current + 1} 张与第 ${exchange.to + 1} 张交换 · Esc 取消`
                : clean
                  ? "高清预览 · 按 Esc 返回调整"
                  : tab === "marks"
                    ? "拖动水印调整位置，空白文字不会被导出。"
                    : tab === "output"
                      ? "使用原片合成，单张照片的编辑保持不变。"
                      : "格内拖动调整位置，拖到另一格交换照片。"}
            </span>
            <div>
              <span
                className="collage-output-size"
                data-preview={exchange ? true : undefined}
                title={pixelDetail(exchange ?? layout)}
              >
                {exchange && "预演 · "}
                {layoutIssue ? "尺寸待确认" : pixelLabel(exchange ?? layout)}
              </span>
              <button className="button secondary" type="button" disabled={!!busy} onClick={close}>
                返回编辑
              </button>
              <button
                className={desk.open && desk.selected.length ? "button secondary" : "button primary"}
                type="button"
                title="只输出当前编辑的这份拼图。多份导出请在草稿列表勾选。"
                disabled={disabled || !!qualityIssue}
                onClick={() => void run(true)}
              >
                {busy === "export"
                  ? "正在预检…"
                  : busy === "directory"
                    ? "正在选择目录…"
                    : desk.open && desk.selected.length
                      ? "仅导出当前"
                      : directory
                        ? "预检并导出拼图"
                        : "选择输出目录"}
              </button>
            </div>
          </footer>
        </section>
      </Modal>
      <DraftDialogs
        desk={desk}
        onOpened={opened}
        onDiscard={onClose}
        onRepair={() => {
          setReplacement(desk.repair);
          desk.setRepair(undefined);
          setPicking("repair");
        }}
      />
      {batch && (
        <BatchDrafts
          desk={desk}
          documents={documents}
          directory={directory}
          format={format}
          quality={quality}
          onDirectory={chooseDirectory}
          onFormat={onFormat}
          onQuality={onQuality}
          onRun={runBatch}
          onClose={() => {
            setBatch(false);
            setError("");
          }}
          busy={!!busy}
          error={error}
          skip={props.collision === "skip"}
        />
      )}
      {picking && (
        <PhotoChooser
          photos={photos}
          initial={
            picking === "create"
              ? []
              : picking === "repair" && replacement
                ? readCollage(replacement, desk.byPath).photos
                : included
          }
          textScale={props.textScale ?? 1}
          onClose={() => {
            setPicking(undefined);
            setReplacement(undefined);
          }}
          onApply={(order) => {
            if (picking === "edit") {
              chooseOrder(range, order);
              changeTab("layout");
            } else if (desk.create(order, picking === "repair" ? replacement : undefined)) opened();
            setPicking(undefined);
            setReplacement(undefined);
          }}
        />
      )}
    </>
  );
}
