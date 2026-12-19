import { ensureFontsLoaded, fontsChangedEvent, previewFontFamily } from "./font-library";
import { isGraphicSource, isNonTextSource, paintGraphicLayer } from "./layer-graphics";
import { extractPhotoPalette } from "./photo-colors";
import { layoutWatermarkText, paintWatermarkText } from "./watermark-text";
import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useId, useMemo, useRef, useState } from "react";
import Konva from "konva";
import { Group, Image as CanvasImage, Layer, Line, Rect, Stage, Text } from "react-konva";
import { calculateGeometry, layerPosition, resolveLayerText } from "./editor-model";
import { baseScale, clampZoom, fitCamera, isVisible, previewMaximumZoom, safeRect, snapSelection, zoomAt, type Camera, type Guide, type Point } from "./canvas-camera";
import { usePreviewBackdrop } from "./use-preview-backdrop";
import { useEditorPhoto } from "./use-editor-photo";
import { finishReframe, prepareReframe, useInterruptibleCamera, useFittedView, usePhotoArrival } from "./workspace/motion";
import { ReferencePhoto } from "./workspace/ReferencePhoto";
import { bitmapCrop } from "./photo-crop";
import { rotatedPhotoBitmap } from "./photo-transform";
import { arrangeSelection, moveSelection, unionBounds, type AlignReference, type ArrangeAction, type LayerPatch, type MeasuredLayer } from "./selection-model";
import { selectGroupedLayer, selectionLocked } from "./layer-groups";
import { markTint, isBrandImage } from "./brand-marks";
import { loadMarkPreview } from "./signature-image";
import { signatureDimensions } from "./personal-profile";
import type { EditorDocument, PhotoAsset, WatermarkLayer, Rect as SceneRect, RegionId } from "./types";

export interface EditorCanvasHandle {
  setZoom: (zoom: number, animate?: boolean) => void;
  fit: () => void;
  isInteracting: () => boolean;
  arrange: (action: ArrangeAction, reference: AlignReference) => void;
}
// Only coordinates live here. Weak keys release a removed/replaced photo
// automatically. Proofing has its own per-original camera, independent of this.
export type EditorViews = WeakMap<PhotoAsset, {
  camera: Camera;
  viewport: { width: number; height: number };
  sceneWidth: number;
  sceneHeight: number;
}>;

export interface EditorCanvasProps {
  views?: EditorViews;
  photo: PhotoAsset;
  document: EditorDocument;
  selectedLayerIds: string[];
  editingGroupId?: string;
  snapEnabled: boolean;
  onZoomChange: (zoom: number) => void;
  onSelectionChange: (ids: string[]) => void;
  onLayersCommit: (patches: LayerPatch[]) => void;
  onArrangeCommit?: (patches: LayerPatch[], action: ArrangeAction, reference: AlignReference) => void;
  onEditContent?: (id: string) => void;
  readOnly?: boolean;
  imageOnly?: boolean;
  showReference?: boolean;
  peekOriginal?: boolean;
  original?: boolean;
}

// React owns document changes. Konva owns transient camera/drag positions.
// These must not be sent through the document store on each input event.
export const EditorCanvas = memo(forwardRef<EditorCanvasHandle, EditorCanvasProps>(function EditorCanvas({
  photo, document: design, selectedLayerIds, editingGroupId, snapEnabled, onZoomChange, onSelectionChange, onLayersCommit, onArrangeCommit, onEditContent, views, peekOriginal = false, readOnly = false, imageOnly = false, original = false, showReference = false,
}, ref) {
  const maximumZoom = readOnly ? previewMaximumZoom : 300;
  const fitPadding = readOnly && imageOnly ? 0 : 40;
  const helpId = useId();
  const viewportRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const backgroundRef = useRef<Konva.Group>(null);
  const objectsRef = useRef<Konva.Group>(null);
  const overlayRef = useRef<Konva.Group>(null);
  const selectionRef = useRef<Konva.Group>(null);
  useInterruptibleCamera(viewportRef);
  const selectionIds = useRef(selectedLayerIds);
  selectionIds.current = selectedLayerIds;
  const guidesRef = useRef<Konva.Group>(null);
  const camera = useRef<Camera>({ x: 0, y: 0, scale: 1 });
  const fitted = useRef(true);
  const zoomFrame = useRef<number | null>(null);
  const drag = useRef<{ node: Konva.Group; items: { node: Konva.Group; layer: WatermarkLayer; origin: Point }[]; bounds: SceneRect; regions: { id: RegionId; bounds: SceneRect }[]; others: { bounds: SceneRect; name: string }[]; cancelled: boolean } | null>(null);
  const pan = useRef<{ pointerId: number; start: Point; origin: Camera; fit: boolean } | null>(null);
  const spacePressed = useRef(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const previousSize = useRef(size);
  const previousView = useRef({ original, imageOnly, crop: JSON.stringify(photo.crop) });
  const savedViews = useRef(new Map<boolean, { camera: Camera; size: typeof size; fit: boolean }>());
  const geometry = useMemo(() => calculateGeometry(photo, design), [photo, design]);
  const cropKey = JSON.stringify(photo.crop);
  const { image: originalPhoto, error: photoError, loading: photoLoading, retry: retryPhoto } = useEditorPhoto(photo);
  const editorPhoto = useMemo(() => originalPhoto && rotatedPhotoBitmap(originalPhoto, photo.width, photo.height, photo.crop?.rotation), [originalPhoto, photo.width, photo.height, photo.crop?.rotation]);
  const { image, error } = usePreviewBackdrop(photo, design.frame, geometry, editorPhoto, !photoLoading && !photoError);
  const photoCrop = useMemo(() => editorPhoto ? bitmapCrop(photo, editorPhoto.width, editorPhoto.height) : undefined, [photo, editorPhoto]);
  const clipPhoto = useCallback((context: Konva.Context) => {
    context.beginPath();
    context.roundRect(0, 0, geometry.photo.width, geometry.photo.height,
      Math.min(design.frame.radius * 2, geometry.photo.width / 2, geometry.photo.height / 2));
    context.closePath();
  }, [geometry.photo.width, geometry.photo.height, design.frame.radius]);
  const selectedLayers = readOnly ? [] : design.layers.filter(layer => selectedLayerIds.includes(layer.id) && isVisible(layer, design.regions));
  const visibleLayers = design.layers.filter(layer => isVisible(layer, design.regions));
  // Font readiness changes text measurement even if the document is unchanged.
  const [fontRevision, setFontRevision] = useState(0);
  const [fontError, setFontError] = useState("");
  const fontFamilies = JSON.stringify(visibleLayers.filter(layer => !isNonTextSource(layer.source)).map(layer => layer.fontFamily));
  const needsPalette = visibleLayers.some(layer => layer.source === "paletteStrip" && !layer.paletteOptions?.colors?.length);
  const maxPaletteCount = needsPalette
    ? Math.max(5, ...visibleLayers.filter(layer => layer.source === "paletteStrip").map(layer => layer.paletteOptions?.count ?? 5))
    : 0;
  const [photoPaletteColors, setPhotoPaletteColors] = useState<string[]>([]);
  useEffect(() => {
    if (!maxPaletteCount) { setPhotoPaletteColors(colors => colors.length ? [] : colors); return; }
    let alive = true;
    void extractPhotoPalette(photo, maxPaletteCount).then((colors) => {
      if (alive) setPhotoPaletteColors(colors);
    });
    return () => { alive = false; };
  }, [photo.thumbnailDataUrl, cropKey, maxPaletteCount]);
  useEffect(() => {
    let alive = true;
    const load = () => { void ensureFontsLoaded(JSON.parse(fontFamilies) as string[]).then(() => {
      if (alive) { setFontError(""); setFontRevision(value => value + 1); }
    }).catch((error: unknown) => { if (alive) setFontError(String(error)); }); };
    load();
    window.addEventListener(fontsChangedEvent, load);
    return () => { alive = false; window.removeEventListener(fontsChangedEvent, load); };
  }, [fontFamilies]);
  useEffect(() => {
    let alive = true;
    const update = () => { if (alive) setFontRevision(value => value + 1); };
    void document.fonts.ready.then(update);
    document.fonts.addEventListener("loadingdone", update);
    return () => { alive = false; document.fonts.removeEventListener("loadingdone", update); };
  }, []);

  function reportZoom() {
    if (zoomFrame.current !== null) return;
    zoomFrame.current = requestAnimationFrame(() => {
      zoomFrame.current = null;
      onZoomChange(camera.current.scale / baseScale(geometry.width) * 100);
    });
  }
  function applyCamera(next: Camera) {
    const rescale = next.scale !== camera.current.scale;
    camera.current = next;
    const attrs = { x: next.x, y: next.y, scaleX: next.scale, scaleY: next.scale };
    backgroundRef.current?.setAttrs(attrs);
    objectsRef.current?.setAttrs(attrs);
    // Avoid clearing and repainting an empty, viewport-sized third canvas.
    // Selection syncs this transform before its first visible frame.
    if (selectionIds.current.length) {
      overlayRef.current?.setAttrs(attrs);
      if (rescale) showSelection();
    }
    reportZoom();
  }
  function fit() {
    if (drag.current || pan.current || !size.width) return;
    fitted.current = true;
    const previous = camera.current;
    prepareReframe(viewportRef.current);
    applyCamera(fitCamera(size, geometry, maximumZoom, fitPadding));
    finishReframe(viewportRef.current, previous, camera.current);
  }
  function setZoom(percent: number, anchor = { x: size.width / 2, y: size.height / 2 }) {
    if (drag.current || pan.current) return;
    fitted.current = false;
    applyCamera(zoomAt(camera.current, baseScale(geometry.width) * clampZoom(percent, maximumZoom) / 100, anchor));
  }
  useImperativeHandle(ref, () => ({
    setZoom(percent, animate = false) {
      if (!animate) return setZoom(percent);
      const previous = camera.current;
      prepareReframe(viewportRef.current);
      setZoom(percent);
      finishReframe(viewportRef.current, previous, camera.current);
    },
    fit,
    isInteracting: () => !!drag.current || !!pan.current,
    arrange(action, reference) {
      if (readOnly || drag.current || pan.current || selectionLocked(design, selectionIds.current)) return;
      const patches = arrangeSelection(action, reference, measureSelection(), design.layers, geometry, design.regions);
      if (!patches.length) return;
      if (onArrangeCommit) onArrangeCommit(patches, action, reference);
      else onLayersCommit(patches);
    },
  }));

  useLayoutEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element;
      setSize(previous => previous.width === width && previous.height === height ? previous : { width, height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!readOnly || !viewportRef.current) return;
    const modal = viewportRef.current.closest('[role="dialog"]');
    if (imageOnly || (modal && !modal.contains(document.activeElement))) {
      viewportRef.current.focus({ preventScroll: true });
    }
  }, [readOnly, imageOnly]);
  useLayoutEffect(() => {
    if (!views || readOnly) return;
    return () => {
      const viewport = previousSize.current;
      if (!viewport.width || !viewport.height) return;
      if (fitted.current) views.delete(photo);
      else views.set(photo, {
        camera: camera.current, viewport, sceneWidth: geometry.width, sceneHeight: geometry.height,
      });
    };
  }, [views, photo, readOnly, geometry.width, geometry.height]);

  useLayoutEffect(() => {
    if (!size.width || !size.height) return;
    const previous = previousView.current;
    const session = !readOnly && !previousSize.current.width ? views?.get(photo) : undefined;
    if (session && session.sceneWidth === geometry.width && session.sceneHeight === geometry.height) {
      camera.current = session.camera;
      previousSize.current = session.viewport;
      fitted.current = false;
    }
    const swapped = readOnly && previous.original !== original;
    if (swapped) {
      savedViews.current.set(previous.original, { camera: camera.current, size: previousSize.current, fit: fitted.current });
    }
    const restored = swapped ? savedViews.current.get(original) : undefined;
    const reset = previous.imageOnly !== imageOnly || (!readOnly && previous.crop !== cropKey);
    if (reset || swapped) fitted.current = reset || (restored?.fit ?? true);
    const before = restored?.camera ?? camera.current;
    const bounds = restored?.size ?? previousSize.current;
    if (zoomFrame.current !== null) {
      cancelAnimationFrame(zoomFrame.current);
      zoomFrame.current = null;
    }
    if (fitted.current) applyCamera(fitCamera(size, geometry, maximumZoom, fitPadding));
    else applyCamera({ ...before, x: before.x + (size.width - bounds.width) / 2, y: before.y + (size.height - bounds.height) / 2 });
    finishReframe(viewportRef.current, before, camera.current);
    previousSize.current = size;
    previousView.current = { original, imageOnly, crop: cropKey };
  }, [size.width, size.height, geometry.width, geometry.height, fitPadding, original, imageOnly, cropKey, readOnly]);

  useFittedView(viewportRef, photo.id, camera, fitted, !original && !showReference && !imageOnly, geometry.photo);
  usePhotoArrival(viewportRef, !!editorPhoto && size.width > 0 && !imageOnly);

  function selectedNodes(ids = selectionIds.current) {
    return objectsRef.current?.find<Konva.Group>((node: Konva.Node) => node.hasName("watermark-layer") && ids.includes(node.id())) ?? [];
  }
  function measureSelection(ids = selectionIds.current): MeasuredLayer[] {
    return selectedNodes(ids).map(node => ({ id: node.id(), position: node.position(),
      bounds: node.findOne<Konva.Text>("Text")!.getClientRect({ relativeTo: objectsRef.current! }) }));
  }
  function showSelection() {
    const group = selectionRef.current;
    if (!group) return;
    for (const node of selectedNodes()) {
      const text = node.findOne<Konva.Text>("Text");
      const box = group.findOne<Konva.Rect>((box: Konva.Node) => box.id() === `selection-${node.id()}`);
      if (!text || !box) continue;
      // Padding belongs to the UI, not image pixels. Keep just one quiet
      // outline on each member, even while the camera is zooming.
      const pad = 3 / Math.max(0.001, camera.current.scale);
      box.setAttrs({ visible: true, x: node.x(), y: node.y(), rotation: node.rotation(),
        width: text.width() + pad * 2, height: text.height() + pad * 2,
        offsetX: text.width() / 2 + pad, offsetY: text.height() / 2 + pad });
    }
  }
  useLayoutEffect(() => {
    if (!selectedLayerIds.length) return;
    const { x, y, scale } = camera.current;
    overlayRef.current?.setAttrs({ x, y, scaleX: scale, scaleY: scale });
    showSelection();
  }, [selectedLayerIds, design, photo, fontRevision, size.width]);

  function showGuides(guides: Guide[]) {
    const container = guidesRef.current;
    if (!container) return;
    for (const axis of ["x", "y"] as const) {
      const group = container.findOne<Konva.Group>(`.guide-${axis}`)!;
      const guide = guides.find(item => item.axis === axis);
      group.visible(!!guide);
      if (!guide) continue;
      group.findOne<Konva.Line>("Line")!.setAttrs({ stroke: guide.color,
        points: axis === "x" ? [guide.value, 0, guide.value, geometry.height] : [0, guide.value, geometry.width, guide.value] });
      group.findOne<Konva.Text>("Text")!.setAttrs({ text: guide.label, fill: guide.color,
        x: axis === "x" ? guide.value + 10 : 12, y: axis === "y" ? Math.max(0, guide.value - 28) : 10 });
    }
  }
  function cancelDrag() {
    const active = drag.current;
    if (!active) return;
    active.cancelled = true;
    active.items.forEach(item => item.node.position(item.origin));
    active.node.stopDrag();
    showSelection();
    showGuides([]);
    drag.current = null;
  }
  function stopPan(cancel = false) {
    const active = pan.current;
    if (!active) return;
    pan.current = null;
    if (cancel) {
      fitted.current = active.fit;
      applyCamera(active.origin);
    }
    if (viewportRef.current?.hasPointerCapture(active.pointerId)) viewportRef.current.releasePointerCapture(active.pointerId);
    if (viewportRef.current) viewportRef.current.style.cursor = readOnly || spacePressed.current ? "grab" : "";
  }

  // Non-passive wheel handling suppresses browser zoom. Ordinary wheel pans the
  // camera, including horizontal trackpad input, without any scrollable mega DOM.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      if (drag.current || pan.current || viewport.dataset.peek) return;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1;
      if (readOnly || event.ctrlKey || event.metaKey) {
        if (!event.deltaY) return;
        const bounds = viewport.getBoundingClientRect();
        const zoom = camera.current.scale / baseScale(geometry.width) * 100;
        setZoom(zoom * Math.exp(-event.deltaY * unit * 0.0015), { x: event.clientX - bounds.left, y: event.clientY - bounds.top });
      } else {
        fitted.current = false;
        const dx = event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX;
        const dy = event.shiftKey && !event.deltaX ? 0 : event.deltaY;
        applyCamera({ ...camera.current, x: camera.current.x - dx * unit, y: camera.current.y - dy * unit });
      }
    };
    viewport.addEventListener("wheel", wheel, { passive: false });
    return () => viewport.removeEventListener("wheel", wheel);
  }, [size.height, geometry.width, onZoomChange, readOnly]);

  useEffect(() => {
    const blur = () => { cancelDrag(); stopPan(); spacePressed.current = false; if (viewportRef.current) viewportRef.current.style.cursor = ""; };
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("blur", blur);
      if (drag.current) { drag.current.cancelled = true; drag.current.node.stopDrag(); drag.current = null; }
      if (zoomFrame.current !== null) cancelAnimationFrame(zoomFrame.current);
    };
  }, []);

  function select(id: string, extend: boolean) {
    if (readOnly) return;
    viewportRef.current?.focus({ preventScroll: true });
    const next = selectGroupedLayer(design, selectionIds.current, id, extend, true, editingGroupId);
    selectionIds.current = next;
    onSelectionChange(next);
  }
  function startDrag(node: Konva.Group) {
    if (selectionLocked(design, selectionIds.current)) { node.stopDrag(); return; }
    const items = selectedNodes().map(item => ({ node: item, layer: design.layers.find(layer => layer.id === item.id())!, origin: item.position() }));
    const bounds = unionBounds(measureSelection());
    if (!bounds || !items.some(item => item.node === node)) { node.stopDrag(); return; }
    const regions = [...new Set(items.map(item => item.layer.region))].filter(id => id !== "canvas")
      .map(id => ({ id, bounds: safeRect(geometry.regions[id], design.regions[id].safePadding) }));
    const others = measureSelection(visibleLayers.filter(layer => !selectionIds.current.includes(layer.id)).map(layer => layer.id))
      .map(item => ({ bounds: item.bounds, name: design.layers.find(layer => layer.id === item.id)!.name }));
    drag.current = { node, items, bounds, regions, others, cancelled: false };
    showSelection();
  }
  function moveDrag(node: Konva.Group, event: MouseEvent | TouchEvent) {
    const active = drag.current;
    const primary = active?.items.find(item => item.node === node);
    if (!active || !primary) return;
    const delta = { x: node.x() - primary.origin.x, y: node.y() - primary.origin.y };
    const snapped = snapSelection(active.bounds, delta, geometry, active.regions, active.others, camera.current.scale, snapEnabled && !event.ctrlKey && !event.metaKey);
    active.items.forEach(item => item.node.position({ x: item.origin.x + snapped.delta.x, y: item.origin.y + snapped.delta.y }));
    showSelection(); showGuides(snapped.guides);
  }
  function commitMove() {
    const active = drag.current;
    showGuides([]);
    drag.current = null;
    if (!active || active.cancelled) return;
    const primary = active.items.find(item => item.node === active.node)!;
    const delta = { x: primary.node.x() - primary.origin.x, y: primary.node.y() - primary.origin.y };
    const patches = Math.abs(delta.x) > 1e-9 || Math.abs(delta.y) > 1e-9
      ? moveSelection(design.layers.filter(layer => selectionIds.current.includes(layer.id)), geometry, delta) : [];
    if (patches.length) onLayersCommit(patches);
  }

  return <><div className={`canvas-viewport design-canvas${readOnly ? " result-preview-canvas" : ""}`} data-photo-ready={!!editorPhoto} data-peek={peekOriginal || undefined} ref={viewportRef} data-modal-initial={readOnly ? "" : undefined} tabIndex={0} role="group"
    aria-label={`${photo.fileName} 的${readOnly ? original ? "原图预览" : "成品预览" : "相框设计画布"}`} aria-describedby={helpId}
    onBlur={event => { spacePressed.current = false; if (!pan.current) event.currentTarget.style.cursor = ""; }}
    onContextMenu={event => event.preventDefault()}
    onPointerDownCapture={event => {
      if (peekOriginal) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (!event.isPrimary || drag.current || pan.current) return;
      if (event.button !== 0 && event.button !== 1) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      const point = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
      const hit = stageRef.current?.getIntersection(point);
      if (readOnly || event.button === 1 || spacePressed.current || !hit) {
        event.preventDefault(); event.stopPropagation();
        event.currentTarget.focus({ preventScroll: true });
        if (!readOnly && event.button === 0 && !spacePressed.current) onSelectionChange([]);
        pan.current = { pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY }, origin: { ...camera.current }, fit: fitted.current };
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.style.cursor = "grabbing";
      }
    }}
    onPointerMove={event => {
      const active = pan.current;
      if (!active || active.pointerId !== event.pointerId) return;
      // Clicking to focus or clear a layer must leave auto-fit intact.
      fitted.current = active.fit && event.clientX === active.start.x && event.clientY === active.start.y;
      applyCamera({ ...active.origin, x: active.origin.x + event.clientX - active.start.x, y: active.origin.y + event.clientY - active.start.y });
    }}
    onPointerUp={event => { if (pan.current?.pointerId === event.pointerId) stopPan(); }}
    onPointerCancel={() => { stopPan(true); cancelDrag(); }}
    onLostPointerCapture={() => stopPan()}
    onKeyDown={event => {
      if (readOnly) {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const directions: Record<string, Point> = { ArrowLeft: { x: 1, y: 0 }, ArrowRight: { x: -1, y: 0 }, ArrowUp: { x: 0, y: 1 }, ArrowDown: { x: 0, y: -1 } };
        const direction = directions[event.key];
        if (direction && !pan.current) {
          event.preventDefault(); event.stopPropagation(); fitted.current = false;
          const step = event.shiftKey ? 100 : 40;
          applyCamera({ ...camera.current, x: camera.current.x + direction.x * step, y: camera.current.y + direction.y * step });
        }
        return;
      }
      if (event.code === "Space") { event.preventDefault(); spacePressed.current = true; event.currentTarget.style.cursor = "grab"; return; }
      if (event.key === "Escape") {
        const moving = !!drag.current || !!pan.current;
        if (moving || selectionIds.current.length) {
          event.preventDefault();
          event.stopPropagation();
          cancelDrag();
          stopPan(true);
          if (!moving) onSelectionChange([]);
        }
        return;
      }
      if (drag.current || pan.current || !selectedLayers.length || selectionLocked(design, selectionIds.current) || event.ctrlKey || event.metaKey || event.altKey) return;
      const directions: Record<string, Point> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };
      const direction = directions[event.key];
      if (!direction) return;
      event.preventDefault();
      event.stopPropagation();
      const step = event.shiftKey ? 10 : 1;
      onLayersCommit(moveSelection(design.layers.filter(layer => selectionIds.current.includes(layer.id)), geometry, { x: direction.x * step, y: direction.y * step }));
    }}
    onKeyUp={event => { if (event.code === "Space") { spacePressed.current = false; event.currentTarget.style.cursor = pan.current ? "grabbing" : ""; } }}
  >
    <Stage className="konva-stage" ref={stageRef} width={size.width} height={size.height}>
      <Layer listening={false}>
        <Group ref={backgroundRef} name="background-world">
          <Rect visible={!!editorPhoto || !!image} width={geometry.width} height={geometry.height} fill={design.frame.color} />
          {image && <CanvasImage name="preview-backdrop" image={image} width={geometry.width} height={geometry.height} />}
          {editorPhoto && <Group x={geometry.photo.x} y={geometry.photo.y} clipFunc={clipPhoto}>
            <CanvasImage name="preview-photo" image={editorPhoto} crop={photoCrop} width={geometry.photo.width} height={geometry.photo.height} />
            {(design.frame.photoBorderWidth ?? 0) > 0 && (() => {
              const photoRadius = Math.min(design.frame.radius * 2, geometry.photo.width / 2, geometry.photo.height / 2);
              const bw = Math.min(design.frame.photoBorderWidth!, geometry.photo.width / 2, geometry.photo.height / 2);
              return (
                <Rect
                  name="preview-photo-border"
                  x={bw / 2}
                  y={bw / 2}
                  width={Math.max(0, geometry.photo.width - bw)}
                  height={Math.max(0, geometry.photo.height - bw)}
                  cornerRadius={Math.max(0, photoRadius - bw / 2)}
                  stroke={design.frame.photoBorderColor || "#FFFFFF"}
                  strokeWidth={bw}
                  listening={false}
                />
              );
            })()}
          </Group>}
        </Group>
      </Layer>
      <Layer listening={!readOnly}>
        <Group ref={objectsRef} name="objects-world" clipX={0} clipY={0} clipWidth={geometry.width} clipHeight={geometry.height}>
          {visibleLayers.map(layer => <Watermark key={layer.id} layer={layer} tint={markTint(layer,design.frame)} text={resolveLayerText(layer, photo)}
            position={layerPosition(layer, geometry)} paletteColors={photoPaletteColors} fontRevision={fontRevision} readOnly={readOnly}
            onSelect={extend => select(layer.id, extend)}
            onEdit={() => { if (!layer.locked) onEditContent?.(layer.id); }}
            onDragStart={startDrag}
            onDragMove={moveDrag}
            onDragEnd={commitMove} />)}
        </Group>
      </Layer>
      <Layer listening={false}>
        <Group ref={overlayRef} name="overlay-world" visible={!readOnly} clipX={0} clipY={0} clipWidth={geometry.width} clipHeight={geometry.height}>
          <Group ref={selectionRef}>
            {selectedLayers.map(layer => <Rect key={layer.id} id={`selection-${layer.id}`}
              name="selection-box" stroke="#539dee" strokeWidth={1.25} strokeScaleEnabled={false} />)}
          </Group>
          <Group ref={guidesRef}>
            {(["x", "y"] as const).map(axis => <Group name={`guide-${axis}`} key={axis} visible={false}>
              <Line strokeWidth={1} strokeScaleEnabled={false} dash={[7, 5]} />
              <Text fontSize={15} padding={4} />
            </Group>)}
          </Group>
        </Group>
      </Layer>
    </Stage>
    {peekOriginal && <div className="original-hold">
      <ReferencePhoto image={originalPhoto} label={`${photo.fileName} 完整原片`} />
      <span role="status">
        {photoError ? originalPhoto ? "仅显示原片缩略图" : "无法读取原片" : originalPhoto ? "完整原片" : "正在读取原片"} · 松开返回
      </span>
    </div>}
    {fontError && <div className="canvas-preview-status" role="alert">字体加载失败：{fontError}</div>}
    {!image && <div className="canvas-preview-status" role="status">{error ? "相框预览生成失败，请重新选择照片" : <DelayedStatus text="正在生成相框预览…" />}</div>}
    {image && error && <div className="canvas-preview-status" role="status">相框预览更新失败，请重新选择照片</div>}
    {(photoError || (image && photoLoading)) && (
      <div className="canvas-photo-status" role="status">
        {photoError ? <>
          {!originalPhoto ? "原片和缩略图都无法读取。"
            : photoError.includes("原片内容已改变") ? "原片已改变，正在显示旧缩略图。请从「添加照片」菜单核对原片。"
            : "高清照片读取失败，当前显示缩略图。"}
          <button className="restore-field" type="button" onClick={retryPhoto}>重新加载照片</button>
        </> : <DelayedStatus text="正在加载高清照片…" />}
      </div>
    )}
    <span id={helpId} className="sr-only">{readOnly ? `只读成品预览。滚轮缩放，鼠标拖动或方向键平移，Shift 加方向键加速平移。${imageOnly ? "Escape 或 F11 返回编辑。" : "使用上方按钮调整缩放或适应窗口，F11 进入全屏，Escape 返回编辑。"}` : "Ctrl 或 Command 加滚轮缩放，滚轮平移，空格加拖动或鼠标中键平移。按住反斜杠键查看原片。Shift 点选可多选，Ctrl 或 Command 拖动临时关闭吸附。可在图层列表选择水印，聚焦画布后用方向键微调，Shift 加方向键移动十个单位，Escape 取消拖动。"}</span>
  </div>
    {readOnly && showReference && <ReferencePhoto image={originalPhoto} label={`${photo.fileName} 完整原片`} />}
  </>;
}));

// Brief thumbnail/backdrop loads are common while stepping through a shoot.
// Keep the status node available to callers but announce only sustained waits.
function DelayedStatus({ text }: { text: string }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), 240);
    return () => window.clearTimeout(timer);
  }, []);
  return visible ? text : null;
}

function Watermark({ layer, text,tint, position, paletteColors, fontRevision, readOnly, onSelect, onEdit, onDragStart, onDragMove, onDragEnd }: {
  layer: WatermarkLayer; text: string; tint?:string; position: Point; paletteColors: readonly string[]; fontRevision: number; readOnly: boolean; onSelect: (extend: boolean) => void; onEdit: () => void;
  onDragStart: (node: Konva.Group) => void; onDragMove: (node: Konva.Group, event: MouseEvent | TouchEvent) => void; onDragEnd: (node: Konva.Group) => void;
}) {
  const textRef = useRef<Konva.Text>(null);
  const groupRef = useRef<Konva.Group>(null);
  const hitRef = useRef<Konva.Rect>(null);
  const [signature, setSignature] = useState<{source:string;image:HTMLImageElement|HTMLCanvasElement} | null>(null);
  useEffect(() => {
    let alive=true;
    if ((layer.source === "signatureImage"||isBrandImage(layer.source,text)) && signatureDimensions(text)) void loadMarkPreview(text,tint,layer.brandOptions?.round).then(image=>{if(alive)setSignature({source:text,image});}).catch(()=>{if(alive)setSignature(null);});
    return ()=>{alive=false;};
  },[layer.source,text,tint,layer.brandOptions?.round]);
  const layout = useMemo(
    () => layoutWatermarkText(layer, text),
    [
      text,
      layer.source,
      layer.fontSize,
      layer.fontFamily,
      layer.fontWeight,
      layer.letterSpacing,
      layer.lineHeight,
      layer.textAlign,
      layer.textOptions,
      layer.shapeOptions,
      layer.paletteOptions,
      layer.markOptions,
      layer.brandOptions,
      fontRevision,
    ],
  );
  const drawText = useCallback((context: Konva.Context) => {
    if (layer.source === "signatureImage"||isBrandImage(layer.source,text)) {
      if (signature?.source === text) context.drawImage(signature.image,0,0,layout.width,layout.height);
      return;
    }
    if (isGraphicSource(layer.source)) {
      const scale = layer.shapeOptions?.kind === "dot"
        ? (textRef.current?.getAbsoluteScale().x ?? 1) * context.getCanvas().getPixelRatio()
        : undefined;
      paintGraphicLayer(context, layer, paletteColors, scale);
      return;
    }
    paintWatermarkText(context, layout, layer.color);
  }, [layout, layer, paletteColors, signature, text]);
  useLayoutEffect(() => {
    const node = textRef.current;
    if (!node) return;
    // Re-measure loaded fonts, including CJK; never estimate with text.length.
    node.fontFamily(previewFontFamily(layer.fontFamily));
    node.offset({ x: node.width() / 2, y: node.height() / 2 });
    hitRef.current?.setAttrs({ x: -node.width() / 2 - 8, y: -node.height() / 2 - 6, width: node.width() + 16, height: node.height() + 12 });
  }, [
    text,
    layer.source,
    layer.fontSize,
    layer.fontFamily,
    layer.fontWeight,
    layer.letterSpacing,
    layer.lineHeight,
    layer.textAlign,
    layer.textOptions,
    layer.shapeOptions,
    layer.paletteOptions,
    layer.markOptions,
    layer.brandOptions,
    fontRevision,
  ]);
  return <Group ref={groupRef} id={layer.id} name="watermark-layer" {...position} rotation={layer.rotation} draggable={!readOnly && !layer.locked} listening={!readOnly} dragDistance={4}
    onMouseDown={event => { if (event.evt.button === 0) { onSelect(event.evt.shiftKey); if (event.evt.shiftKey) groupRef.current?.stopDrag(); } }} onTouchStart={() => onSelect(false)}
    onDblClick={onEdit} onDblTap={onEdit}
    onMouseEnter={event => { event.target.getStage()!.container().style.cursor = "grab"; }}
    onMouseLeave={event => { event.target.getStage()!.container().style.cursor = ""; }}
    onDragStart={event => onDragStart(event.target as Konva.Group)}
    onDragMove={event => onDragMove(event.target as Konva.Group, event.evt as MouseEvent | TouchEvent)}
    onDragEnd={event => onDragEnd(event.target as Konva.Group)}>
    <Rect ref={hitRef} fill="rgba(0,0,0,0)" />
    <Text key={fontRevision} ref={textRef} text={isNonTextSource(layer.source)||isBrandImage(layer.source,text) ? "" : text} fontFamily={previewFontFamily(layer.fontFamily)} fontSize={layer.fontSize} fontStyle={String(layer.fontWeight)}
      width={layout.width} height={layout.height} sceneFunc={drawText}
      fill={layer.color} opacity={layer.opacity} listening={false} />
  </Group>;
}
