import { useLayoutEffect, useRef, type RefObject } from "react";
import type { Rect } from "../types";
import { motionFor } from "./motion";

type View = { camera: { x: number; y: number; scale: number }; rect: Rect; bounds: Rect };
type Pending = { from: View; turn: number };
export function cropShade(bounds: Rect, rect: Rect) {
  return `M0 0H${bounds.width}V${bounds.height}H0Z M${rect.x} ${rect.y}h${rect.width}v${rect.height}h${-rect.width}Z`;
}
function screen({ camera: c, rect: r }: View) {
  return {
    x: c.x + c.scale * r.x,
    y: c.y + c.scale * r.y,
    width: r.width * c.scale,
    height: r.height * c.scale,
  };
}
function changed(a: Rect, b: Rect) {
  return a.x !== b.x || a.y !== b.y || a.width !== b.width || a.height !== b.height;
}

// Animate the visual guides, never the drag target or the crop model. A
// discrete quarter turn uses one compositor transform for the entire photo.
export function useCropMotion(viewport: RefObject<HTMLDivElement | null>, view: View) {
  const pending = useRef<Pending | undefined>(undefined);
  const running = useRef<(() => void) | undefined>(undefined);
  function stop() {
    pending.current = undefined;
    running.current?.();
  }
  function prepare(turn = 0) {
    stop();
    if (viewport.current && motionFor(viewport.current) !== "off") pending.current = { from: view, turn };
  }
  useLayoutEffect(() => {
    const root = viewport.current;
    if (!root) return;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const events = ["pointerdown", "wheel", "keydown", "blur", "resize"] as const;
    for (const name of events) window.addEventListener(name, stop, true);
    media.addEventListener("change", stop);
    return () => {
      for (const name of events) window.removeEventListener(name, stop, true);
      media.removeEventListener("change", stop);
      stop();
    };
  }, []);
  useLayoutEffect(() => {
    const request = pending.current,
      root = viewport.current;
    pending.current = undefined;
    if (!request || !root) return;
    const plane = root.querySelector<HTMLElement>(".crop-plane");
    const mode = motionFor(root);
    if (!plane || mode === "off") return;
    const { from, turn } = request;
    const start = screen(from),
      end = screen(view);
    if (!turn && !changed(start, end)) return;
    const ratio = from.camera.scale / view.camera.scale;
    if (!Number.isFinite(ratio) || ratio <= 0 || !end.width || !end.height) return;
    if (mode === "quiet" || turn) {
      const oldX = from.camera.x + (from.bounds.width * from.camera.scale) / 2;
      const oldY = from.camera.y + (from.bounds.height * from.camera.scale) / 2;
      const dx = oldX - view.camera.x - (view.bounds.width * view.camera.scale) / 2;
      const dy = oldY - view.camera.y - (view.bounds.height * view.camera.scale) / 2;
      const sequence =
        mode === "quiet"
          ? [{ opacity: 0.7 }, { opacity: 1 }]
          : [
              { transform: `translate(${dx}px,${dy}px) rotate(${-turn}deg) scale(${ratio})` },
              {
                transform: `translate(${dx * 0.5}px,${dy * 0.5}px) rotate(${-turn / 2}deg) scale(${Math.min(1, ratio) * 0.91})`,
                offset: 0.5,
              },
              { transform: "none" },
            ];
      const animation = plane.animate(sequence, {
        duration: mode === "quiet" ? 110 : 290,
        easing: "cubic-bezier(.24,.1,.22,1)",
      });
      const clear = () => {
        if (running.current === cancel) running.current = undefined;
      };
      const cancel = () => {
        animation.cancel();
        clear();
      };
      running.current = cancel;
      animation.onfinish = clear;
      return;
    }
    const surface = plane.querySelector<HTMLElement>(".crop-photo-surface")!;
    const guides = plane.querySelector<HTMLElement>(".crop-guides")!;
    const mask = plane.querySelector("path")!;
    const handles = Array.from(plane.querySelectorAll<HTMLElement>("[data-crop-handle]"), (node) => {
      const side = node.dataset.cropHandle!;
      return {
        node,
        x: side.includes("w") ? 0 : side.includes("e") ? 1 : 0.5,
        y: side.includes("n") ? 0 : side.includes("s") ? 1 : 0.5,
      };
    });
    let frame = 0;
    const maskTarget = mask.getAttribute("d")!;
    const started = performance.now();
    function finish() {
      cancelAnimationFrame(frame);
      surface.style.removeProperty("transform");
      guides.style.removeProperty("transform");
      for (const { node } of handles) node.style.removeProperty("transform");
      mask.setAttribute("d", maskTarget);
      running.current = undefined;
    }
    function draw(time: number) {
      const elapsed = Math.min(1, Math.max(0, (time - started) / 200));
      if (elapsed >= 1) {
        finish();
        return;
      }
      const k = (1 - elapsed) ** 3;
      const dx = k * (start.x - end.x),
        dy = k * (start.y - end.y);
      const dw = k * (start.width - end.width),
        dh = k * (start.height - end.height);
      surface.style.transform = `translate(${k * (from.camera.x - view.camera.x)}px,${k * (from.camera.y - view.camera.y)}px) scale(${1 + k * (ratio - 1)})`;
      guides.style.transform = `translate(${dx}px,${dy}px) scale(${1 + dw / end.width},${1 + dh / end.height})`;
      for (const { node, x, y } of handles)
        node.style.transform = `translate(-50%,-50%) translate(${dx + x * dw}px,${dy + y * dh}px)`;
      if (changed(from.rect, view.rect)) {
        const mix = (a: number, b: number) => b + (a - b) * k;
        mask.setAttribute(
          "d",
          cropShade(view.bounds, {
            x: mix(from.rect.x, view.rect.x),
            y: mix(from.rect.y, view.rect.y),
            width: mix(from.rect.width, view.rect.width),
            height: mix(from.rect.height, view.rect.height),
          }),
        );
      }
      frame = requestAnimationFrame(draw);
    }
    running.current = finish;
    draw(started);
  });
  return { prepare, stop };
}
