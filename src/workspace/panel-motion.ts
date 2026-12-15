import { useLayoutEffect, useRef, type RefObject } from "react";
import { motionFor } from "./motion";

type Move = { node: HTMLElement; frames: Keyframe[] };

// Keep a single cancellable set of effects per tool. A second input cancels
// visual work only. Focus, scrolling and document updates never wait for it.
function animateGroup(root: HTMLElement, moves: Move[], duration = 180) {
  const media = matchMedia("(prefers-reduced-motion: reduce)");
  const played = moves.flatMap(({ node, frames }) =>
    node.animate ? [node.animate(frames, { duration, easing: "cubic-bezier(.2,.75,.23,1)" })] : [],
  );
  if (!played.length) return;
  const events = ["pointerdown", "keydown", "wheel", "resize", "blur"] as const;
  const cancel = () => {
    played.forEach((effect) => effect.cancel());
    events.forEach((name) => window.removeEventListener(name, cancel, true));
    media.removeEventListener("change", cancel);
  };
  if (!root.isConnected) {
    cancel();
    return;
  }
  events.forEach((name) => window.addEventListener(name, cancel, true));
  media.addEventListener("change", cancel);
  played[played.length - 1].onfinish = cancel;
  return cancel;
}

// Let <details> own its keyboard semantics and "open" state. Animate only the
// space its neighbours gain or lose, including native keyboard activation.
export function useDisclosureMotion(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const shell = ref.current;
    if (!shell) return;
    let stop: (() => void) | undefined;
    let frame = 0;
    function activate(event: MouseEvent) {
      const summary = event.target instanceof Element ? event.target.closest("summary") : null;
      const section = summary?.parentElement;
      if (
        !(section instanceof HTMLDetailsElement) ||
        !section.matches(
          ".frame-section,.smart-text-controls,.photo-color-picker,.raw-exif,.source-location,.export-compression,.project-dependencies",
        ) ||
        motionFor(section) !== "smooth"
      )
        return;
      stop?.();
      cancelAnimationFrame(frame);
      const wasOpen = section.open;
      // Measure neighbours before the browser toggles. Do not mask an
      // interactive fieldset with a height animation while buttons are live.
      const peers: Array<[HTMLElement, number]> = [];
      for (let el = section.nextElementSibling; el && peers.length < 10; el = el.nextElementSibling) {
        if (el instanceof HTMLElement && !el.hidden) peers.push([el, el.getBoundingClientRect().top]);
      }
      frame = requestAnimationFrame(() => {
        if (!section.isConnected || wasOpen === section.open || event.defaultPrevented) return;
        const moves: Move[] = [];
        for (const [node, top] of peers) {
          const delta = top - node.getBoundingClientRect().top;
          if (Math.abs(delta) < 2) continue;
          const offset = Math.sign(delta) * Math.min(42, Math.abs(delta));
          moves.push({
            node,
            frames: [
              { transform: `translateY(${offset}px)`, opacity: 0.47 },
              { transform: "none", opacity: 1 },
            ],
          });
        }
        if (moves.length) stop = animateGroup(section, moves, 170);
      });
    }
    shell.addEventListener("click", activate, true);
    return () => {
      cancelAnimationFrame(frame);
      stop?.();
      shell.removeEventListener("click", activate, true);
    };
  }, [ref]);
}

export function useTemplateMotion(ref: RefObject<HTMLDivElement | null>, rows: boolean, source: string) {
  const positions = useRef<Map<string, DOMRect> | undefined>(undefined);
  const pending = useRef(false);
  function prepare() {
    const list = ref.current;
    if (!list || motionFor(list) !== "smooth") return;
    const frame = list.getBoundingClientRect();
    const previous = new Map<string, DOMRect>();
    for (const card of list.querySelectorAll<HTMLElement>("[data-template-key]")) {
      const thumb = card.querySelector<HTMLElement>(".template-preview");
      if (!thumb) continue;
      const rect = thumb.getBoundingClientRect();
      if (rect.bottom >= frame.top && rect.top <= frame.bottom) previous.set(card.dataset.templateKey!, rect);
      if (previous.size >= 24) break;
    }
    positions.current = previous;
    pending.current = true;
  }
  useLayoutEffect(() => {
    const list = ref.current;
    const old = positions.current;
    if (!list || !old || !pending.current) return;
    pending.current = false;
    positions.current = undefined;
    if (motionFor(list) !== "smooth") return;
    const moves: Move[] = [];
    const bounds = list.getBoundingClientRect();
    for (const card of list.querySelectorAll<HTMLElement>("[data-template-key]")) {
      const from = old.get(card.dataset.templateKey!);
      if (!from) continue;
      const thumb = card.querySelector<HTMLElement>(".template-preview");
      if (!thumb) continue;
      const to = thumb.getBoundingClientRect();
      if (!to.width || !to.height || to.bottom < bounds.top || to.top > bounds.bottom) continue;
      const dx = from.x - to.x + (from.width - to.width) / 2,
        dy = from.y - to.y + (from.height - to.height) / 2;
      const zoom = Math.min(from.width / to.width, from.height / to.height);
      if (Math.abs(dx) + Math.abs(dy) < 1 && Math.abs(zoom - 1) < 0.01) continue;
      moves.push({
        node: thumb,
        frames: [
          { transform: `translate(${dx}px,${dy}px) scale(${zoom})`, opacity: 0.68 },
          { transform: "none", opacity: 1 },
        ],
      });
    }
    return animateGroup(list, moves, 205);
  }, [ref, rows, source]);
  return prepare;
}
