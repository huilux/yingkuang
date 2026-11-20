import { lazy, Suspense, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowsIn, ArrowsOutSimple, CaretLeft, CaretRight, Minus, Plus, X } from "@phosphor-icons/react";
import { originalPreviewDocument, previewStep } from "./result-preview-model";
import { Modal } from "./Modal";
import { NumericInput } from "./NumericInput";
import { previewMaximumZoom } from "./canvas-camera";
import { usePreviewFullscreen } from "./use-preview-fullscreen";
import type { EditorCanvasHandle } from "./EditorCanvas";
import type { EditorDocument, PhotoAsset } from "./types";

const EditorCanvas = lazy(() => import("./EditorCanvas").then(({ EditorCanvas }) => ({ default: EditorCanvas })));
const noSelection: string[] = [];
const ignoreEdit = () => {};

export function ResultPreview({ photo, document, photos, documents, onClose, onFullscreenChange, startFullscreen = false }: { photo: PhotoAsset; document: EditorDocument; photos?: PhotoAsset[]; documents?: Record<string,EditorDocument>; onClose: () => void; onFullscreenChange: (value: boolean) => void; startFullscreen?: boolean }) {
  const titleId = useId();
  const helpId = useId();
  const canvas = useRef<EditorCanvasHandle>(null);
  const dialog = useRef<HTMLElement>(null);
  const restoreCanvasFocus = useRef(false);
  const [zoom, setZoom] = useState(100);
  const [previewId,setPreviewId]=useState(photo.id);
  const [pinnedOriginal,setPinnedOriginal]=useState(false);
  const [holdingOriginal,setHoldingOriginal]=useState(false);
  const original=pinnedOriginal || holdingOriginal;
  const sequence=photos?.filter(item=>documents?.[item.id]) ?? [photo];
  const current=sequence.find(item=>item.id===previewId) ?? sequence[0] ?? photo;
  const design=documents?.[current.id] ?? document;
  const currentPhoto=useMemo(()=>original?{...current,crop:undefined}:current,[current,original]);
  const currentDocument=useMemo(()=>original?originalPreviewDocument(design):design,[design,original]);
  const index=Math.max(0,sequence.findIndex(item=>item.id===current.id));
  function navigate(direction: number) {
    if(canvas.current?.isInteracting())return;
    const next=previewStep(sequence,current.id,direction);
    if(next===current.id)return;
    const focused=dialog.current?.ownerDocument.activeElement;
    restoreCanvasFocus.current=!!focused?.closest(".result-preview-canvas");
    setHoldingOriginal(false);setPreviewId(next);
  }
  useLayoutEffect(()=>{
    const root=dialog.current;
    const focused=root?.ownerDocument.activeElement;
    // A photo change replaces the focused canvas, or disables an end button.
    // Keep available toolbar controls focused; recover only a lost canvas/focus.
    if(root && (restoreCanvasFocus.current || !root.contains(focused ?? null) || focused?.matches(":disabled")))
      root.querySelector<HTMLElement>(".result-preview-canvas")?.focus({preventScroll:true});
    restoreCanvasFocus.current=false;
  },[current.id]);
  useEffect(()=>{
    const release=(event:KeyboardEvent)=>{if(event.code==="Space" || event.key===" ")setHoldingOriginal(false);};
    const blur=()=>setHoldingOriginal(false);
    window.addEventListener("keyup",release);window.addEventListener("blur",blur);
    return ()=>{window.removeEventListener("keyup",release);window.removeEventListener("blur",blur);};
  },[]);
  const screen = usePreviewFullscreen(dialog, onClose, onFullscreenChange, startFullscreen);
  const imageOnly = (screen.fullscreen || screen.starting) && !screen.error;
  useEffect(() => {
    const frame = requestAnimationFrame(() => canvas.current?.fit());
    return () => cancelAnimationFrame(frame);
  }, [imageOnly,current.id,original]);
  return <Modal className="result-preview-backdrop" onClose={() => { void screen.close(); }}>
    <section ref={dialog} className={`result-preview-dialog${imageOnly ? " is-fullscreen" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={helpId}
      onKeyDownCapture={event => {
        const target=event.target as HTMLElement;
        const editable=target.closest("input,textarea,select,[role=combobox],[contenteditable=true]");
        if (editable || event.nativeEvent.isComposing) return;
        const command=event.ctrlKey || event.metaKey || event.altKey || event.shiftKey;
        if(!command && !screen.pending && !canvas.current?.isInteracting()) {
          if(event.key==="PageUp" || event.key==="PageDown") {event.preventDefault();event.stopPropagation();navigate(event.key==="PageUp"?-1:1);return;}
          if(event.key.toLowerCase()==="c") {event.preventDefault();event.stopPropagation();if(!event.repeat)setPinnedOriginal(value=>!value);return;}
          if((event.code==="Space" || event.key===" ") && target.closest(".result-preview-canvas")) {event.preventDefault();event.stopPropagation();setHoldingOriginal(true);return;}
        }
        const fullscreenKey = event.key === "F11" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
        if (fullscreenKey || event.key === "Escape") {
          event.preventDefault(); event.stopPropagation();
          if (event.repeat) return;
          if (event.key === "Escape" || imageOnly) void screen.close();
          else void screen.enter();
        }
      }}>
      <header className="result-preview-header" inert={imageOnly} aria-hidden={imageOnly}>
        <div className="result-preview-title"><h2 id={titleId}>{original?"原图预览":"成品预览"}</h2><span title={current.fileName}>{current.fileName}</span></div>
        <div className="result-preview-actions">
          <button className="icon-button" type="button" aria-label="缩小预览" disabled={zoom <= 10} onClick={() => canvas.current?.setZoom(zoom / 1.25)}><Minus aria-hidden="true" /></button>
          <label className="result-preview-zoom"><NumericInput label="预览缩放比例" value={Math.round(zoom)} min={10} max={previewMaximumZoom} onCommit={value => canvas.current?.setZoom(value)} onExit={() => dialog.current?.querySelector<HTMLElement>(".result-preview-canvas")?.focus({preventScroll:true})} /><span>%</span></label>
          <button className="icon-button" type="button" aria-label="放大预览" disabled={zoom >= previewMaximumZoom} onClick={() => canvas.current?.setZoom(zoom * 1.25)}><Plus aria-hidden="true" /></button>
          <button className="button secondary" type="button" onClick={() => canvas.current?.fit()}><ArrowsIn aria-hidden="true" />适应窗口</button>
          <button className="button secondary" type="button" aria-label="进入全屏预览" title="F11 全屏预览，Esc 返回编辑" disabled={screen.pending} onClick={() => { void screen.enter(); }}><ArrowsOutSimple aria-hidden="true" />全屏</button>
          <button className="button secondary" data-modal-initial type="button" aria-label="关闭成品预览" disabled={screen.pending} onClick={() => { void screen.close(); }}><X aria-hidden="true" />返回编辑</button>
          <span className="preview-navigation">
            <button className="icon-button" type="button" aria-label="预览上一张" title="上一张（PageUp）" disabled={index===0 || screen.pending} onClick={()=>navigate(-1)}><CaretLeft aria-hidden="true" /></button>
            <span aria-label="预览位置">{index+1} / {sequence.length || 1}</span>
            <button className="icon-button" type="button" aria-label="预览下一张" title="下一张（PageDown）" disabled={index>=sequence.length-1 || screen.pending} onClick={()=>navigate(1)}><CaretRight aria-hidden="true" /></button>
            <button className="button secondary" type="button" aria-label="切换原图对比" aria-pressed={original} title="C 切换对比；画布聚焦时按住空格临时看原图" onClick={()=>setPinnedOriginal(value=>!value)}>{original?"查看成品":"查看原图"}</button>
          </span>
        </div>
      </header>
      <Suspense fallback={<div className="canvas-viewport"><div className="canvas-loading" role="status"><span className="skeleton canvas-skeleton" /><strong>正在加载预览</strong></div></div>}>
        <EditorCanvas key={current.id} ref={canvas} photo={currentPhoto} document={currentDocument} readOnly imageOnly={imageOnly} selectedLayerIds={noSelection} snapEnabled={false} onZoomChange={setZoom} onSelectionChange={ignoreEdit} onLayersCommit={ignoreEdit} />
      </Suspense>
      {screen.error && <div className="result-preview-error" role="alert">{screen.error}</div>}
      <footer id={helpId}>滚轮缩放 · 拖动或方向键平移 · PageUp/PageDown 切图 · 按住空格看原图 · C 切换对比 · F11 全屏 · Esc 返回编辑</footer>
      <span className="sr-only" aria-live="polite">{current.fileName}，第 {index+1} 张，共 {sequence.length || 1} 张，{original?"原图，未应用裁切、旋转、相框与水印":"成品"}</span>
    </section>
  </Modal>;
}
