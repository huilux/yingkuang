import { useLayoutEffect, useRef, type RefObject } from "react";
import { motionFor } from "./motion";

const ease = "cubic-bezier(.2,.75,.24,1)";
type Position = { item: HTMLElement; key: string; time: number };

// The selected photograph and aria-activedescendant change synchronously.
// Only the hairline moves. Never transform a thumbnail or its hit target.
export function useSelectionMotion(
  viewport: RefObject<HTMLElement | null>,
  key: string | undefined,
  selector: string,
  revision?: unknown,
) {
  const previous = useRef<Position | undefined>(undefined);
  useLayoutEffect(() => {
    const parent = viewport.current;
    const marker = parent?.querySelector<HTMLElement>(selector);
    const item = marker?.parentElement;
    const before = previous.current;
    if (!parent || !marker || !item || !key) {
      previous.current = undefined;
      return;
    }
    const now = performance.now();
    previous.current = { item, key, time: now };
    const mode = motionFor(marker);
    if (!marker.animate || !before || before.key === key || mode === "off") return;
    const quick = now - before.time < 95;
    // Held keys and quiet mode only fade the marker. Reading bounds after
    // each virtual row update would force synchronous layout for no move.
    const old = !quick && mode === "smooth" && before.item.isConnected
      ? before.item.getBoundingClientRect() : null;
    const next = old && item.getBoundingClientRect();
    const dx = old && next ? old.left - next.left : 0;
    const dy = old && next ? old.top - next.top : 0;
    const adjacent =
      old && next &&
      next.width &&
      next.height &&
      old.width &&
      old.height &&
      Math.abs(dx) < parent.clientWidth * 0.85 &&
      Math.abs(dy) < parent.clientHeight * 0.92;
    let animation: Animation;
    if (adjacent) {
      const x = old.width / next.width,
        y = old.height / next.height;
      animation = marker.animate(
        [
          { transform: `translate(${dx}px,${dy}px) scale(${x},${y})`, opacity: 0.68 },
          { transform: "none", opacity: 1 },
        ],
        { duration: 175, easing: ease },
      );
    } else {
      animation = marker.animate([{ opacity: quick ? 0.72 : 0.32 }, { opacity: 1 }], {
        duration: quick ? 65 : 105,
        easing: "ease-out",
      });
    }
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const stop = () => animation.cancel();
    media.addEventListener("change", stop);
    return () => {
      stop();
      media.removeEventListener("change", stop);
    };
  }, [viewport, key, selector, revision]);
}

type Axis = "scrollTop" | "scrollLeft";
const scrolling = new WeakMap<HTMLElement, { stop: () => void; target: number }>();
export function pendingRevealTarget(node: HTMLElement) {
  return scrolling.get(node)?.target;
}
export function stopReveal(node: HTMLElement) {
  scrolling.get(node)?.stop();
}

// A short nearby step gets eased scrolling. Home, End, resize and large
// virtual jumps must reveal the new target immediately. Repeated keys always
// refer to the current index, never to the last completed animation.
export function reveal(node: HTMLElement, axis: Axis, to: number, nearby: boolean, reflect?: () => void) {
  const active = scrolling.has(node);
  stopReveal(node);
  const start = node[axis];
  const distance = to - start;
  if (!distance) return;
  const dimension = axis === "scrollTop" ? node.clientHeight : node.clientWidth;
  if (!nearby || Math.abs(distance) > dimension * 0.85 || motionFor(node) !== "smooth") {
    node[axis] = to;
    reflect?.();
    return;
  }
  const begin = performance.now();
  const media = matchMedia("(prefers-reduced-motion: reduce)");
  let frame: number;
  function stop() {
    cancelAnimationFrame(frame);
    node.removeEventListener("wheel", stop);
    node.removeEventListener("pointerdown", stop);
    media.removeEventListener("change", finish);
    scrolling.delete(node);
  }
  function finish() {
    stop();
    node[axis] = to;
    reflect?.();
  }
  function advance(now: number) {
    const t = Math.max(0, (now - begin) / (active ? 78 : 155));
    if (t >= 1) {
      finish();
      return;
    }
    node[axis] = start + distance * (1 - (1 - t) ** 3);
    frame = requestAnimationFrame(advance);
  }
  node.addEventListener("wheel", stop, { passive: true });
  node.addEventListener("pointerdown", stop);
  media.addEventListener("change", finish);
  scrolling.set(node, { stop, target: to });
  frame = requestAnimationFrame(advance);
}
