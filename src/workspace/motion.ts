import { useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import type { Rect } from "../types";
import type { Camera } from "../canvas-camera";
import type { MotionPreference } from "../ui-preferences";

type Origin = { left: number; top: number; at: number };
type FittedView = { photoId: string; photo: Rect; camera: RefObject<Camera>; fitted: RefObject<boolean> };
const scenes = new WeakMap<HTMLElement, FittedView>();
const incoming = new WeakMap<HTMLElement, Origin>();
const arrivals = new WeakMap<HTMLElement, number>();
const moving = new WeakMap<HTMLElement, Animation>();
const reduceQuery = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(update: () => void) {
  const media = window.matchMedia(reduceQuery);
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}

const reducedMotion = () => window.matchMedia(reduceQuery).matches;
export function useReducedMotion() {
  return useSyncExternalStore(subscribeReducedMotion, reducedMotion);
}

export function motionFor(element: Element): MotionPreference {
  if (reducedMotion()) return "off";
  const mode = element.closest<HTMLElement>("[data-motion]")?.dataset.motion;
  return mode === "off" || mode === "quiet" ? mode : "smooth";
}

// All interaction coordinates and the logical Konva camera are final on the
// first frame. Only the composite surface is eased, never the authored image.
export function prepareReframe(owner: Element | null) {
  const viewport =
    owner instanceof HTMLElement && owner.matches(".design-canvas")
      ? owner
      : owner?.closest(".app-shell")?.querySelector<HTMLElement>(".editor-panel .design-canvas");
  if (!viewport || motionFor(viewport) !== "smooth" || viewport.closest(".is-browsing")) return;
  const { left, top } = viewport.getBoundingClientRect();
  incoming.set(viewport, { left, top, at: performance.now() });
}

export function finishReframe(viewport: HTMLElement | null, from: Camera, to: Camera) {
  if (!viewport) return;
  const origin = incoming.get(viewport);
  if (!origin) return;
  incoming.delete(viewport);
  if (
    performance.now() - origin.at > 350 ||
    motionFor(viewport) !== "smooth" ||
    from.scale <= 0 ||
    to.scale <= 0
  )
    return;
  const node = viewport.querySelector<HTMLElement>(".konva-stage");
  if (!node?.animate) return;
  const ratio = from.scale / to.scale;
  if (ratio < 0.45 || ratio > 2.2) return;
  const bounds = viewport.getBoundingClientRect();
  const x = origin.left - bounds.left + from.x - to.x * ratio;
  const y = origin.top - bounds.top + from.y - to.y * ratio;
  if (Math.abs(x) < 1 && Math.abs(y) < 1 && Math.abs(ratio - 1) < 0.002) return;
  playSurfaceMotion(
    viewport,
    node.animate([{ transform: `translate(${x}px,${y}px) scale(${ratio})` }, { transform: "none" }], {
      duration: 185,
      easing: "cubic-bezier(.2,.78,.24,1)",
    }),
  );
  return true;
}

// Only two already-mounted, fitted views of the same print may share a move.
// Manual crops, parallel comparisons and pure fullscreen remain direct.
export function useFittedView(
  viewport: RefObject<HTMLElement | null>,
  photoId: string,
  camera: RefObject<Camera>,
  fitted: RefObject<boolean>,
  enabled: boolean,
  photo: Rect,
) {
  useLayoutEffect(() => {
    const node = viewport.current;
    if (!node || !enabled) return;
    scenes.set(node, { photoId, camera, fitted, photo });
    const origin = edits.get(node);
    if (origin) {
      edits.delete(node);
      const now = photograph(node);
      if (now && origin.id === photoId && performance.now() - origin.at < 400)
        movePrint(node, origin.rect, now, 200);
    }
    finishPhotoRoute(node);
    return () => {
      scenes.delete(node);
    };
  }, [viewport, photoId, camera, fitted, enabled, photo]);
}

function matchProof(surface: HTMLElement, entering: boolean) {
  const shell = surface.closest(".app-shell");
  if (!shell || shell.classList.contains("is-browsing") || motionFor(surface) !== "smooth") return;
  const editor = shell.querySelector<HTMLElement>(".editor-panel .design-canvas[data-photo-ready=true]");
  const proof = shell.querySelector<HTMLElement>(".result-preview-canvas[data-photo-ready=true]");
  if (!editor || !proof) return;
  const from = entering ? editor : proof;
  const to = entering ? proof : editor;
  const source = scenes.get(from),
    target = scenes.get(to);
  if (!source?.fitted.current || !target?.fitted.current || source.photoId !== target.photoId) return;
  const { left, top } = from.getBoundingClientRect();
  incoming.set(to, { left, top, at: performance.now() });
  return finishReframe(to, source.camera.current, target.camera.current);
}

export function leaveProof(root: HTMLElement | null) {
  if (root) matchProof(root, false);
}

function playSurfaceMotion(viewport: HTMLElement, transition: Animation) {
  moving.get(viewport)?.cancel();
  moving.set(viewport, transition);
  transition.onfinish = transition.oncancel = () => {
    if (moving.get(viewport) === transition) moving.delete(viewport);
  };
}

// Each photo has one canvas. Ease its first usable frame only. A high-res
// upgrade, metadata change or a held compare key must never fade it again.
export function usePhotoArrival(viewport: RefObject<HTMLElement | null>, ready: boolean) {
  const shown = useRef(false);
  useLayoutEffect(() => {
    const node = viewport.current;
    const parent = node?.parentElement;
    if (!ready || !node || !parent || shown.current) return;
    shown.current = true;
    const mode = motionFor(node);
    if (mode === "off" || node.closest(".is-browsing .editor-panel") || moving.has(node)) return;
    if (finishPhotoRoute(node)) return;
    const now = performance.now();
    const recent = arrivals.get(parent);
    arrivals.set(parent, now);
    if (recent === undefined && node.classList.contains("result-preview-canvas") && matchProof(node, true))
      return;
    if (recent !== undefined && now - recent < 210) return;
    const surface = node.querySelector<HTMLElement>(".konva-stage");
    if (!surface?.animate) return;
    playSurfaceMotion(
      node,
      surface.animate([{ opacity: mode === "quiet" ? 0.92 : 0.78 }, { opacity: 1 }], {
        duration: mode === "quiet" ? 95 : 148,
        easing: "ease-out",
      }),
    );
  }, [viewport, ready]);
}

export function useInterruptibleCamera(viewport: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const node = viewport.current;
    if (!node) return;
    const media = window.matchMedia(reduceQuery);
    const stop = () => {
      incoming.delete(node);
      edits.delete(node);
      moving.get(node)?.cancel();
      moving.delete(node);
    };
    // A pointer must never be hit-tested against animated coordinates.
    window.addEventListener("pointerdown", stop, true);
    window.addEventListener("keydown", stop, true);
    window.addEventListener("wheel", stop, { capture: true, passive: true });
    window.addEventListener("blur", stop);
    media.addEventListener("change", stop);
    return () => {
      stop();
      window.removeEventListener("pointerdown", stop, true);
      window.removeEventListener("keydown", stop, true);
      window.removeEventListener("wheel", stop, true);
      window.removeEventListener("blur", stop);
      media.removeEventListener("change", stop);
    };
  }, [viewport]);
}

// The marker follows the active tool, even if text scaling or docking
// changes the row height. A live resize uses real button bounds.
export function useTabMarker(ref: RefObject<HTMLDivElement | null>, active: string, vertical: boolean) {
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const selected = root.querySelector<HTMLElement>("button[aria-selected=true]");
    if (!selected) {
      root.removeAttribute("data-indicator");
      return;
    }
    const update = () => {
      const pos = vertical ? selected.offsetTop : selected.offsetLeft;
      const size = vertical ? selected.offsetHeight : selected.offsetWidth;
      root.style.setProperty("--indicator-start", `${pos}px`);
      root.style.setProperty("--indicator-size", `${size}px`);
      root.dataset.indicator = vertical ? "vertical" : "horizontal";
    };
    update();
    const resize = new ResizeObserver(update);
    resize.observe(selected);
    resize.observe(root);
    return () => resize.disconnect();
  }, [ref, active, vertical]);
}

// Templates, the overview and the editor have different outer rectangles.
// Match the inner photograph in screen space. Keep all document, camera and
// export coordinates final from the first frame, and never copy a canvas.
type Anchor = { id: string; at: number; rect: Rect };
const edits = new WeakMap<HTMLElement, Anchor>();
const routes = new WeakMap<HTMLElement, Anchor & { enterGrid: boolean }>();
const routeMoves = new WeakMap<HTMLElement, () => void>();

function photograph(node: HTMLElement) {
  const view = scenes.get(node);
  if (!view?.fitted.current || node.dataset.photoReady !== "true" || !node.querySelector("canvas")?.width)
    return;
  const c = view.camera.current;
  const { left, top } = node.getBoundingClientRect();
  return {
    x: left + c.x + view.photo.x * c.scale,
    y: top + c.y + view.photo.y * c.scale,
    width: view.photo.width * c.scale,
    height: view.photo.height * c.scale,
  };
}
function movePrint(node: HTMLElement, from: Rect, to: Rect, duration: number) {
  const stage = node.querySelector<HTMLElement>(".konva-stage");
  if (!stage?.animate || motionFor(node) !== "smooth" || !to.width || !to.height) return;
  const frame = node.getBoundingClientRect();
  const ratio = from.width / to.width;
  if (ratio < 0.07 || ratio > 6 || Math.abs(from.height / to.height - ratio) > 0.035) return;
  const dx = from.x - frame.left - (to.x - frame.left) * ratio;
  const dy = from.y - frame.top - (to.y - frame.top) * ratio;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(ratio - 1) < 0.001) return;
  playSurfaceMotion(
    node,
    stage.animate([{ transform: `translate(${dx}px,${dy}px) scale(${ratio})` }, { transform: "none" }], {
      duration,
      easing: "cubic-bezier(.22,.74,.19,1)",
    }),
  );
  return true;
}
export function preparePhotoEdit(root: HTMLElement | null) {
  if (!root || root.classList.contains("is-browsing")) return;
  const node = root.querySelector<HTMLElement>(".editor-panel .design-canvas");
  if (!node || motionFor(node) !== "smooth") return;
  const rect = photograph(node);
  if (rect) edits.set(node, { id: scenes.get(node)!.photoId, at: performance.now(), rect });
}
function gridShot(panel: HTMLElement, id: string) {
  const shot = panel.querySelector<HTMLElement>(`[data-photo-context="${CSS.escape(id)}"] .grid-shot`);
  const window = shot?.closest(".grid-viewport");
  if (!shot || !window) return;
  const box = shot.getBoundingClientRect();
  const bounds = window.getBoundingClientRect();
  if (!box.width || !box.height || box.top < bounds.top - 1 || box.bottom > bounds.bottom + 1) return;
  return { shot, rect: { x: box.x, y: box.y, width: box.width, height: box.height } };
}
export function preparePhotoRoute(root: HTMLElement | null, enterGrid: boolean, id: string) {
  const panel = root?.querySelector<HTMLElement>(".editor-panel");
  if (!panel) return;
  routes.delete(panel);
  routeMoves.get(panel)?.();
  if (motionFor(panel) !== "smooth") return;
  const canvas = panel.querySelector<HTMLElement>(".design-canvas");
  const from = enterGrid
    ? canvas && scenes.get(canvas)?.photoId === id && photograph(canvas)
    : gridShot(panel, id)?.rect;
  if (from) routes.set(panel, { id, rect: from, at: performance.now(), enterGrid });
}
export function finishPhotoRoute(element: HTMLElement) {
  const panel = element.closest<HTMLElement>(".editor-panel");
  if (!panel) return;
  const route = routes.get(panel);
  if (!route) return;
  if (performance.now() - route.at > 320 || motionFor(panel) !== "smooth") {
    routes.delete(panel);
    return;
  }
  if (!route.enterGrid) {
    const viewport = panel.querySelector<HTMLElement>(".design-canvas");
    if (!viewport || scenes.get(viewport)?.photoId !== route.id) return;
    const target = photograph(viewport);
    if (!target) return;
    routes.delete(panel);
    return movePrint(viewport, route.rect, target, 210);
  }
  const destination = gridShot(panel, route.id);
  if (!destination) return;
  routes.delete(panel);
  const { shot, rect } = destination;
  const image = shot.querySelector("img");
  const scale = route.rect.width / rect.width;
  if (
    !image?.animate ||
    scale < 0.6 ||
    scale > 10 ||
    Math.abs(route.rect.height / rect.height - scale) > scale * 0.035
  )
    return;
  const dx = route.rect.x - rect.x,
    dy = route.rect.y - rect.y;
  const media = matchMedia(reduceQuery);
  shot.dataset.arriving = "true";
  const animation = image.animate(
    [{ transform: `translate(${dx}px,${dy}px) scale(${scale})` }, { transform: "none" }],
    { duration: 210, easing: "cubic-bezier(.22,.74,.19,1)" },
  );
  const events = ["pointerdown", "wheel", "keydown", "blur", "resize"] as const;
  function stop() {
    animation.cancel();
    delete shot.dataset.arriving;
    for (const e of events) window.removeEventListener(e, stop, true);
    media.removeEventListener("change", stop);
    routeMoves.delete(panel!);
  }
  for (const e of events) window.addEventListener(e, stop, true);
  media.addEventListener("change", stop);
  routeMoves.set(panel, stop);
  animation.onfinish = stop;
  return true;
}
