import { finishPhotoRoute } from "./workspace/motion";
import { Suspense, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ArrowsInSimple, ArrowsOutSimple, SplitHorizontal, Magnet, Minus, Plus } from "@phosphor-icons/react";
import type { EditorCanvasHandle, EditorCanvasProps, EditorViews } from "./EditorCanvas";
import { NumericInput } from "./NumericInput";
import type { EditorDocument, PhotoAsset } from "./types";
import { rangeStyle } from "./EditorControls";

import { createZoomReadout, useZoomPercent, type ZoomReadout } from "./workspace/zoom-readout";
import { useOriginalPeek } from "./workspace/useOriginalPeek";
import { CanvasIssues } from "./workspace/CanvasIssues";
import { EditorCanvas } from "./lazy-editor";

type Props = Omit<EditorCanvasProps, "photo" | "document" | "onZoomChange"> & {
  photo?: PhotoAsset;
  document?: EditorDocument;
  editorRef: RefObject<EditorCanvasHandle | null>;
  loading: boolean;
  welcome: ReactNode;
  overview?: ReactNode;
  blocked?: boolean;
  onRenderStrip: (tools: ReactNode) => ReactNode;
  focusMode: boolean;
  onFocusMode: () => void;
  onToggleSnap: () => void;
};

export function EditorWorkspace({
  photo,
  document,
  loading,
  welcome,
  overview,
  blocked = false,
  onRenderStrip,
  focusMode,
  onFocusMode,
  onToggleSnap,

  editorRef: canvasRef,
  ...canvasProps
}: Props) {
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!overview && panel.current) finishPhotoRoute(panel.current);
  }, [overview, photo?.id]);
  const [views] = useState<EditorViews>(() => new WeakMap());
  const [zoomDisplay] = useState(createZoomReadout);
  const { snapEnabled } = canvasProps;
  const peek = useOriginalPeek(!!photo && !blocked && !overview, photo?.id, canvasRef);
  // The grid reads only inspection thumbnails. Keep the existing camera when
  // returning to the same photo and avoid loading new full-size images in grid.
  const [editedId, setEditedId] = useState(photo?.id);
  if (!overview && photo?.id !== editedId) setEditedId(photo?.id);
  return (
    <>
      <section ref={panel} className="editor-panel" aria-label={overview ? "照片浏览" : "照片编辑"}>
        {overview}
        {loading && !photo ? (
          <div className="canvas-viewport">
            <div className="canvas-loading" aria-live="polite">
              <span className="skeleton canvas-skeleton" />
              <strong>正在读取照片</strong>
              <span>生成缩略图并读取拍摄信息</span>
            </div>
          </div>
        ) : photo && document ? (
          overview && editedId !== photo.id ? null : (
            <Suspense
              fallback={
                <div className="canvas-viewport">
                  <div className="canvas-loading" aria-live="polite">
                    <span className="skeleton canvas-skeleton" />
                    <strong>正在加载编辑器</strong>
                  </div>
                </div>
              }
            >
              <EditorCanvas
                key={photo.id}
                ref={canvasRef}
                {...canvasProps}
                photo={photo}
                views={views}
                peekOriginal={peek.visible}
                document={document}
                onZoomChange={zoomDisplay.set}
              />
            </Suspense>
          )
        ) : (
          welcome
        )}
      </section>
      {onRenderStrip(
        <div className="canvas-toolbar">
          {photo && document && (
            <CanvasIssues key={photo.id} photo={photo} design={document} onEdit={canvasProps.onEditContent} />
          )}
          {photo && document && (
            <>
              <div className="toolbar-group">
                <button
                  className={`tool-button ${snapEnabled ? "selected" : ""}`}
                  type="button"
                  aria-pressed={snapEnabled}
                  aria-label="吸附"
                  title="拖动水印时吸附到边缘和中心线"
                  onClick={onToggleSnap}
                >
                  <Magnet />
                  <span>吸附</span>
                </button>
                <button
                  type="button"
                  className="tool-button peek-original"
                  ref={peek.owner}
                  title="按住查看完整原片（反斜杠键）"
                  aria-label="按住查看原片"
                  aria-pressed={peek.visible}
                  aria-keyshortcuts={"\\"}
                  onPointerDown={(event) => {
                    if (!event.isPrimary || event.button !== 0) return;
                    event.preventDefault();
                    event.currentTarget.setPointerCapture(event.pointerId);
                    peek.start("pointer");
                  }}
                  onPointerUp={peek.end}
                  onPointerCancel={peek.end}
                  onLostPointerCapture={peek.end}
                  onKeyDown={(event) => {
                    if (!event.nativeEvent.isComposing && (event.key === " " || event.key === "Enter")) {
                      event.preventDefault();
                      event.stopPropagation();
                      peek.start("key");
                    }
                  }}
                  onKeyUp={peek.end}
                >
                  <SplitHorizontal />
                  <span>原片</span>
                </button>
                <button
                  className="tool-button focus-mode"
                  type="button"
                  aria-label="专注编辑"
                  aria-pressed={focusMode}
                  title="专注编辑 (F)"
                  onClick={onFocusMode}
                >
                  {focusMode ? <ArrowsInSimple /> : <ArrowsOutSimple />}
                  <span>{focusMode ? "退出专注" : "专注"}</span>
                </button>
              </div>
              <ZoomControls canvasRef={canvasRef} output={zoomDisplay} />
            </>
          )}
        </div>,
      )}
    </>
  );
}

// Wheel motion updates this small readout without rebuilding the grid, browser
// commands, image controls or filmstrip. The camera remains the source of truth.
function ZoomControls({
  canvasRef,
  output,
}: {
  canvasRef: RefObject<EditorCanvasHandle | null>;
  output: ZoomReadout;
}) {
  const zoom = useZoomPercent(output);
  return (
    <div className="zoom-control">
      <button type="button" aria-label="缩小" onClick={() => canvasRef.current?.setZoom(zoom - 10, true)}>
        <Minus />
      </button>
      <input
        aria-label="画布缩放"
        title="Ctrl/⌘ 加滚轮缩放，滚轮或中键拖动平移"
        type="range"
        min="10"
        max="300"
        step="any"
        value={zoom}
        style={rangeStyle(zoom, 10, 300)}
        onChange={(event) => {
          const value = Number(event.currentTarget.value);
          output.set(value);
          canvasRef.current?.setZoom(value);
        }}
      />
      <button type="button" aria-label="放大" onClick={() => canvasRef.current?.setZoom(zoom + 10, true)}>
        <Plus />
      </button>
      <label className="zoom-number" title="编辑视口倍率，100% 不代表原图像素 1:1">
        <NumericInput
          label="缩放比例"
          value={Math.round(zoom)}
          min={10}
          max={300}
          onCommit={(value) => {
            output.set(value);
            canvasRef.current?.setZoom(value);
          }}
        />
        <span>%</span>
      </label>
      <button
        className="fit-button"
        type="button"
        title="适应窗口 (0)"
        onClick={() => canvasRef.current?.fit()}
      >
        适应
      </button>
    </div>
  );
}
