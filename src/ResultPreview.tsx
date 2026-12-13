import { prepareReframe } from "./workspace/motion";
import { pixelCount, pixelLabel, pixelDetail, type PixelSize } from "./pixels";
import { outputDimensions } from "./export-workflow";
import {
  Suspense,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  ArrowsIn,
  ArrowsOutSimple,
  CaretLeft,
  CaretRight,
  Columns,
  DownloadSimple,
  PencilSimple,
  Minus,
  Plus,
  X,
} from "@phosphor-icons/react";
import { originalPreviewDocument, previewStep } from "./result-preview-model";
import { SelectControl } from "./SelectControl";
import { photosInRange, type ReviewRange, type ReviewSets } from "./photo-scope";
import { Modal } from "./Modal";
import { NumericInput } from "./NumericInput";
import { previewMaximumZoom } from "./canvas-camera";
import { usePreviewFullscreen } from "./use-preview-fullscreen";
import type { EditorCanvasHandle } from "./EditorCanvas";
import type { EditorDocument, PhotoAsset } from "./types";

import { createZoomReadout, useZoomPercent, type ZoomReadout } from "./workspace/zoom-readout";
import { EditorCanvas } from "./lazy-editor";
const noSelection: string[] = [];
const ignoreEdit = () => {};

export function ResultPreview({
  vim = false,
  photo,
  document,
  photos,
  sets,
  scopeLabel,
  initialRange = "all",
  documents,
  onClose,
  onExport,
  onEdit,
  fromOverview = false,
  startAt,
  onFullscreenChange,
  startFullscreen = false,
}: {
  vim?: boolean;
  photo: PhotoAsset;
  document: EditorDocument;
  photos?: PhotoAsset[];
  sets?: ReviewSets;
  scopeLabel?: string;
  initialRange?: ReviewRange;
  documents?: Record<string, EditorDocument>;
  onClose: () => void;
  onEdit?: (id: string) => void;
  fromOverview?: boolean;
  startAt?: string;
  onExport?: (range: ReviewRange, reviewedId: string) => void;
  onFullscreenChange: (value: boolean) => void;
  startFullscreen?: boolean;
}) {
  const titleId = useId();
  const helpId = useId();
  const canvas = useRef<EditorCanvasHandle>(null);
  const dialog = useRef<HTMLElement>(null);
  const restoreCanvasFocus = useRef(true);
  const [zoomDisplay] = useState(createZoomReadout);
  const [previewId, setPreviewId] = useState(startAt ?? photo.id);
  const [pinnedOriginal, setPinnedOriginal] = useState(false);
  const [holdingOriginal, setHoldingOriginal] = useState(false);
  const [compare, setCompare] = useState(false);
  const original = pinnedOriginal || holdingOriginal;
  const [range, setRange] = useState<ReviewRange>(initialRange);
  const sequence = useMemo(() => {
    const members = sets ? photosInRange(sets, range) : photos;
    return members?.filter((item) => documents?.[item.id]) ?? [photo];
  }, [sets, range, photos, documents, photo]);
  const current = sequence.find((item) => item.id === previewId) ?? sequence[0] ?? photo;
  const design = documents?.[current.id] ?? document;
  const paperSize = useMemo(() => outputDimensions(current, design, { size: "original" }), [current, design]);
  const shownSize = original ? current : paperSize;
  const currentPhoto = useMemo(
    () => (original ? { ...current, crop: undefined } : current),
    [current, original],
  );
  const currentDocument = useMemo(
    () => (original ? originalPreviewDocument(design) : design),
    [design, original],
  );
  const index = Math.max(
    0,
    sequence.findIndex((item) => item.id === current.id),
  );
  function navigate(direction: number) {
    if (canvas.current?.isInteracting()) return;
    const next = previewStep(sequence, current.id, direction);
    if (next === current.id) return;
    const focused = dialog.current?.ownerDocument.activeElement;
    restoreCanvasFocus.current = !!focused?.closest(".result-preview-canvas");
    setHoldingOriginal(false);
    setPreviewId(next);
  }
  useLayoutEffect(() => {
    const root = dialog.current;
    const focused = root?.ownerDocument.activeElement;
    // A photo change replaces the focused canvas, or disables an end button.
    // Keep available toolbar controls focused; recover only a lost canvas/focus.
    if (
      root &&
      (restoreCanvasFocus.current || !root.contains(focused ?? null) || focused?.matches(":disabled"))
    )
      root.querySelector<HTMLElement>(".result-preview-canvas")?.focus({ preventScroll: true });
    restoreCanvasFocus.current = false;
  }, [current.id]);
  useEffect(() => {
    const release = (event: KeyboardEvent) => {
      if (event.code === "Space" || event.key === " ") setHoldingOriginal(false);
    };
    const blur = () => setHoldingOriginal(false);
    window.addEventListener("keyup", release);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", blur);
    };
  }, []);
  const screen = usePreviewFullscreen(dialog, onClose, onFullscreenChange, startFullscreen);
  const imageOnly = (screen.fullscreen || screen.starting) && !screen.error;
  const paired = compare && !imageOnly && !original;
  function toggleComparison() {
    if (imageOnly || screen.pending || canvas.current?.isInteracting()) return;
    if (!original)
      prepareReframe(dialog.current?.querySelector<HTMLElement>(".result-preview-canvas") ?? null);
    setCompare(!paired);
    setPinnedOriginal(false);
    setHoldingOriginal(false);
  }
  const canEdit = !!onEdit && !!sequence.length && !screen.pending && !imageOnly;
  const offerEdit = !!onEdit && (fromOverview || current.id !== photo.id);
  function editViewed() {
    if (!onEdit || !canEdit || canvas.current?.isInteracting()) return;
    // Only this explicit action changes the editor's current image.
    // Restore the native window successfully before moving the editor.
    void screen.close(() => onEdit(current.id));
  }
  const canExport = !!onExport && !original && !screen.pending && !imageOnly && !!sequence.length;
  const outside =
    sets?.filtered && range !== "filtered"
      ? range === "selected"
        ? sets.hiddenSelected
        : sets.all.length - sets.filtered.length
      : 0;
  return (
    <Modal
      className="result-preview-backdrop"
      onClose={() => {
        void screen.close();
      }}
    >
      <section
        ref={dialog}
        className={`result-preview-dialog${imageOnly ? " is-fullscreen" : ""}${paired ? " is-paired" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={helpId}
        onKeyDownCapture={(event) => {
          const target = event.target as HTMLElement;
          const editable = target.closest("input,textarea,select,[role=combobox],[contenteditable=true]");
          if (editable || event.nativeEvent.isComposing) return;
          if (
            (event.ctrlKey || event.metaKey) &&
            !event.altKey &&
            !event.shiftKey &&
            event.key.toLowerCase() === "e"
          ) {
            event.preventDefault();
            event.stopPropagation();
            if (canExport && !event.repeat && !canvas.current?.isInteracting()) onExport(range, current.id);
            return;
          }
          const command = event.ctrlKey || event.metaKey || event.altKey || event.shiftKey;
          if (!command && !screen.pending && !canvas.current?.isInteracting()) {
            if (canEdit && event.key === "Enter" && target.closest(".result-preview-canvas")) {
              event.preventDefault();
              event.stopPropagation();
              if (!event.repeat) editViewed();
              return;
            }
            if (vim && ["h", "j", "k", "l"].includes(event.key)) {
              event.preventDefault();
              event.stopPropagation();
              navigate(event.key === "h" || event.key === "k" ? -1 : 1);
              return;
            }
            if (!imageOnly && event.key.toLowerCase() === "y") {
              event.preventDefault();
              event.stopPropagation();
              if (!event.repeat) toggleComparison();
              return;
            }
            if (event.key === "PageUp" || event.key === "PageDown") {
              event.preventDefault();
              event.stopPropagation();
              navigate(event.key === "PageUp" ? -1 : 1);
              return;
            }
            if (event.key.toLowerCase() === "c") {
              event.preventDefault();
              event.stopPropagation();
              if (!event.repeat) setPinnedOriginal((value) => !value);
              return;
            }
            if ((event.code === "Space" || event.key === " ") && target.closest(".result-preview-canvas")) {
              event.preventDefault();
              event.stopPropagation();
              setHoldingOriginal(true);
              return;
            }
          }
          const fullscreenKey =
            event.key === "F11" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
          if (fullscreenKey || event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            if (event.repeat) return;
            if (event.key === "Escape" || imageOnly) void screen.close();
            else void screen.enter();
          }
        }}
      >
        <header className="result-preview-header" inert={imageOnly} aria-hidden={imageOnly}>
          <div className="result-preview-title">
            <h2 id={titleId}>{original ? "原图预览" : paired ? "并排对比" : "成品预览"}</h2>
            <span title={current.fileName}>{current.fileName}</span>
            {!paired && (
              <small
                className="preview-pixels"
                title={
                  original
                    ? pixelDetail(current)
                    : `含框原尺寸 · ${pixelDetail(paperSize)}，实际交付以导出设置为准`
                }
              >
                <b>
                  {shownSize.width} × {shownSize.height} px ·{" "}
                </b>
                {pixelCount(shownSize)}
              </small>
            )}
          </div>
          <div className="result-preview-actions">
            <PreviewZoom output={zoomDisplay} canvas={canvas} dialog={dialog} />
            <button className="button secondary" type="button" onClick={() => canvas.current?.fit()}>
              <ArrowsIn aria-hidden="true" />
              适应窗口
            </button>
            <button
              className="button secondary"
              type="button"
              aria-label="进入全屏预览"
              title="F11 全屏预览，Esc 返回编辑"
              disabled={screen.pending}
              onClick={() => {
                void screen.enter();
              }}
            >
              <ArrowsOutSimple aria-hidden="true" />
              全屏
            </button>
            <button
              className="button secondary"
              type="button"
              aria-label="关闭成品预览"
              title="回到进入预览时的位置 (Esc)"
              disabled={screen.pending}
              onClick={() => {
                void screen.close();
              }}
            >
              <X aria-hidden="true" />
              {fromOverview ? "返回总览" : current.id !== photo.id ? "返回原处" : "返回编辑"}
            </button>
            <span className="preview-navigation">
              <button
                className="icon-button"
                type="button"
                aria-label="预览上一张"
                title="上一张（PageUp）"
                disabled={index === 0 || screen.pending}
                onClick={() => navigate(-1)}
              >
                <CaretLeft aria-hidden="true" />
              </button>
              <span aria-label="预览位置">
                {index + 1} / {sequence.length || 1}
              </span>
              <button
                className="icon-button"
                type="button"
                aria-label="预览下一张"
                title="下一张（PageDown）"
                disabled={index >= sequence.length - 1 || screen.pending}
                onClick={() => navigate(1)}
              >
                <CaretRight aria-hidden="true" />
              </button>
              <button
                className="button secondary"
                type="button"
                aria-label="切换原图对比"
                aria-pressed={original}
                title="C 切换对比；画布聚焦时按住空格临时看原图"
                onClick={() => setPinnedOriginal((value) => !value)}
              >
                {original ? "查看成品" : "查看原图"}
              </button>
              <button
                type="button"
                className="button secondary pair-toggle"
                aria-label="并排对比"
                title="并排对比完整原片和成品 (Y)"
                aria-pressed={paired}
                disabled={screen.pending}
                onClick={toggleComparison}
              >
                <Columns aria-hidden />
                并排
              </button>
            </span>
          </div>
        </header>
        {paired && (
          <div className="comparison-labels">
            <span title={pixelDetail(current)}>完整原片 · {pixelLabel(current)}</span>
            <ComparisonZoom output={zoomDisplay} size={paperSize} />
          </div>
        )}
        <Suspense
          fallback={
            <div className="canvas-viewport">
              <div className="canvas-loading" role="status">
                <span className="skeleton canvas-skeleton" />
                <strong>正在加载预览</strong>
              </div>
            </div>
          }
        >
          <EditorCanvas
            key={current.id}
            ref={canvas}
            photo={currentPhoto}
            document={currentDocument}
            readOnly
            imageOnly={imageOnly}
            original={original}
            showReference={paired}
            selectedLayerIds={noSelection}
            snapEnabled={false}
            onZoomChange={zoomDisplay.set}
            onSelectionChange={ignoreEdit}
            onLayersCommit={ignoreEdit}
          />
        </Suspense>
        {screen.error && (
          <div className="result-preview-error" role="alert">
            {screen.error}
          </div>
        )}
        <footer id={helpId} inert={imageOnly}>
          {sets && (
            <label className="review-range">
              预览范围
              <SelectControl
                aria-label="预览范围"
                value={range}
                onChange={(event) => {
                  const next = event.currentTarget.value as ReviewRange;
                  if (!photosInRange(sets, next).length) return;
                  setHoldingOriginal(false);
                  setPreviewId(current.id);
                  setRange(next);
                }}
              >
                <option value="all">{`全部 ${sets.all.length} 张`}</option>
                <option
                  value="selected"
                  disabled={!sets.selected.length}
                >{`已勾选 ${sets.selected.length} 张`}</option>
                {sets.filtered && (
                  <option
                    value="filtered"
                    disabled={!sets.filtered.length}
                  >{`${scopeLabel} ${sets.filtered.length} 张`}</option>
                )}
              </SelectControl>
            </label>
          )}
          {!!outside && <span className="review-outside">含筛选外 {outside} 张</span>}
          <span className="review-hint">
            <span className="review-zoom-hint">滚轮缩放 · PageUp / PageDown 切图 · </span>
            <span className="review-compare-hint">按住空格看原图 · C 切换 · Y 并排 · </span>
            {offerEdit && <span className="review-enter-hint">Enter 编辑 · </span>}
            <span className="review-exit-hint">Esc 返回</span>
          </span>
          {offerEdit && (
            <button
              type="button"
              className="review-edit button secondary"
              title={`进入编辑 ${current.fileName} (Enter)`}
              disabled={!canEdit}
              onClick={editViewed}
            >
              <PencilSimple aria-hidden />
              编辑此张
            </button>
          )}
          {onExport && (
            <button
              className="review-export button secondary"
              type="button"
              disabled={!canExport}
              title={original ? "切回成品后可导出" : "按预览范围和顺序打开导出设置 (Ctrl/⌘+E)"}
              onClick={() => onExport(range, current.id)}
            >
              <DownloadSimple aria-hidden />
              导出 {sequence.length} 张成品
            </button>
          )}
        </footer>
        <span className="sr-only" aria-live="polite">
          {current.fileName}，第 {index + 1} 张，共 {sequence.length || 1} 张，
          {original ? "原图，未应用裁切、旋转、相框与水印" : "成品"}
        </span>
      </section>
    </Modal>
  );
}

function ComparisonZoom({ output, size }: { output: ZoomReadout; size: PixelSize }) {
  const zoom = useZoomPercent(output);
  return (
    <span title={pixelDetail(size)}>
      成品 · {Math.round(zoom)}% · {pixelLabel(size)}
    </span>
  );
}

function PreviewZoom({
  output,
  canvas,
  dialog,
}: {
  output: ZoomReadout;
  canvas: RefObject<EditorCanvasHandle | null>;
  dialog: RefObject<HTMLElement | null>;
}) {
  const zoom = useZoomPercent(output);
  return (
    <>
      <button
        className="icon-button"
        type="button"
        aria-label="缩小预览"
        disabled={zoom <= 10}
        onClick={() => canvas.current?.setZoom(zoom / 1.25, true)}
      >
        <Minus aria-hidden="true" />
      </button>
      <label className="result-preview-zoom" title="滚轮缩放，拖动或方向键平移">
        <NumericInput
          label="预览缩放比例"
          value={Math.round(zoom)}
          min={10}
          max={previewMaximumZoom}
          onCommit={(value) => {
            output.set(value);
            canvas.current?.setZoom(value);
          }}
          onExit={() =>
            dialog.current
              ?.querySelector<HTMLElement>(".result-preview-canvas")
              ?.focus({ preventScroll: true })
          }
        />
        <span>%</span>
      </label>
      <button
        className="icon-button"
        type="button"
        aria-label="放大预览"
        disabled={zoom >= previewMaximumZoom}
        onClick={() => canvas.current?.setZoom(zoom * 1.25, true)}
      >
        <Plus aria-hidden="true" />
      </button>
    </>
  );
}
