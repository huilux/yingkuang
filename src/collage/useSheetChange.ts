import { useLayoutEffect, useRef, type RefObject } from "react";
import { motionFor } from "../workspace/motion";

// A previous proof is only needed when the entire set of photos changes.
// Reuse already decoded preview URLs. Never clone a contact sheet of hundreds
// of cells, an editor document, a full-resolution photo, or the inspector.
function previousPaper(svg: SVGSVGElement) {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.removeAttribute("class");
  copy.removeAttribute("data-reflow");
  copy.removeAttribute("aria-label");
  copy.removeAttribute("role");
  copy
    .querySelectorAll(".collage-focus-ring,.collage-slot > rect,.collage-print-mark > rect")
    .forEach((e) => e.remove());
  copy.querySelectorAll("[class],[data-slot],[data-mark]").forEach((e) => {
    e.removeAttribute("class");
    e.removeAttribute("data-slot");
    e.removeAttribute("data-mark");
  });
  // Clip IDs are document-wide, including invisible and inert SVGs.
  copy.querySelectorAll("[id]").forEach((el) => (el.id += "--outgoing"));
  copy
    .querySelectorAll("[clip-path]")
    .forEach((el) =>
      el.setAttribute("clip-path", el.getAttribute("clip-path")!.replace(/\)$/, "--outgoing)")),
    );
  return copy;
}

type Turn = { play: () => void; stop: () => void };
export function useSheetChange(stage: RefObject<HTMLDivElement | null>) {
  const pending = useRef<Turn | undefined>(undefined);
  function prepare(direction = 0) {
    const root = stage.current;
    pending.current?.stop();
    if (!root) return;
    const mode = motionFor(root);
    if (mode === "off") return;
    const paper = root.querySelector<SVGSVGElement>(".contact-sheet-paper");
    const proof = root.querySelector<HTMLImageElement>(".contact-sheet-preview img");
    const capture = paper?.dataset.ready === "true" && paper.querySelectorAll(".collage-slot").length <= 36;
    const cover = document.createElement("div");
    cover.className = "collage-outgoing";
    cover.setAttribute("aria-hidden", "true");
    cover.inert = true;
    if (capture && paper) cover.append(previousPaper(paper));
    else if (proof) cover.append(proof.cloneNode(false));
    root.append(cover);
    root.dataset.changingSheet = "true";
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    let animation: Animation | undefined;
    const timeout = window.setTimeout(play, 180);
    function stop() {
      window.clearTimeout(timeout);
      media.removeEventListener("change", stop);
      window.removeEventListener("resize", stop);
      root!.removeEventListener("pointerdown", stop, true);
      animation?.cancel();
      cover.remove();
      delete root!.dataset.changingSheet;
      pending.current = undefined;
    }
    function play() {
      if (animation || !cover.isConnected) return;
      window.clearTimeout(timeout);
      if (!cover.animate || motionFor(cover) === "off") {
        stop();
        return;
      }
      const smooth = mode === "smooth";
      const dy = smooth ? -Math.sign(direction) * 9 : 0;
      animation = cover.animate(
        [
          { opacity: cover.childElementCount ? 1 : 0.3, transform: "none" },
          { opacity: 0, transform: `translateY(${dy}px)` },
        ],
        { duration: smooth ? 208 : 104, easing: "cubic-bezier(.32,0,.25,1)", fill: "forwards" },
      );
      animation.onfinish = stop;
    }
    pending.current = { play, stop };
    media.addEventListener("change", stop);
    window.addEventListener("resize", stop);
    root.addEventListener("pointerdown", stop, true);
  }
  useLayoutEffect(() => () => pending.current?.stop(), []);
  return { prepare, ready: () => pending.current?.play() };
}
