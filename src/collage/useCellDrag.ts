import { useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import type { WatermarkLayer } from "../types";
import { clampUnit, panPlacement, photoBounds, type Cell, type Placement } from "./geometry";
export type Interaction = {
  selected: number;
  markId?: string;
  marks: WatermarkLayer[];
  signature?: string;
  cells: Cell[];
  choose: (index: number) => void;
  move: (index: number, next: Placement) => void;
  swap: (from: number, to: number) => void;
  selectMark: (id: string) => void;
  moveMark: (id: string, x: number, y: number) => void;
  begin: () => void;
  cancel: () => void;
  end: () => void;
};
type Travel = ReturnType<typeof photoBounds>;
type Pointer = PointerEvent<SVGSVGElement>;
type Drag = {
  pointer: number;
  view: DOMMatrix;
  clientX: number;
  clientY: number;
  startX: number;
  startY: number;
  active: boolean;
  target:
    | { kind: "mark"; mark: WatermarkLayer }
    | { kind: "photo"; index: number; cell: Cell; travel: Travel; image: SVGImageElement | null };
};
type Options = {
  interaction?: Interaction;
  measure: (index: number) => Travel | null;
  bounds: { width: number; height: number };
  ref: RefObject<SVGSVGElement | null>;
  settle: () => void;
};
type Hover = { from: number; to: number };
const distance = 4;

// Hit-test the committed grid, even when the provisional exchange is moving.
// No crop offset or provisional order enters undo history until pointer-up.
export function useCellDrag({ interaction, measure, bounds, ref, settle }: Options) {
  const drag = useRef<Drag | undefined>(undefined);
  const badge = useRef<HTMLDivElement>(null);
  const destination = useRef<Hover | undefined>(undefined);
  const [hover, setHover] = useState<Hover>();
  const cells = interaction?.cells;
  function locate(event: Pointer, view?: DOMMatrix) {
    // Natural layouts can change the whole paper aspect ratio while previewing
    // a swap. Keep the original coordinate map until the mouse is released.
    const m = view ?? event.currentTarget.getScreenCTM();
    if (!m?.a || !m.d || !cells) return;
    const x = (event.clientX - m.e) / m.a;
    const y = (event.clientY - m.f) / m.d;
    const index = cells.findIndex(
      (c) => x >= c.left && x < c.left + c.width && y >= c.top && y < c.top + c.height,
    );
    return { x, y, index, view: m, scale: m.a };
  }
  function update(next?: Hover) {
    if (next?.from === destination.current?.from && next?.to === destination.current?.to) return;
    destination.current = next;
    setHover(next);
  }
  function start(event: Pointer) {
    if (!interaction || !event.isPrimary || event.button !== 0 || drag.current) return;
    settle();
    const hit = locate(event);
    if (!hit) return;
    const markId =
      event.target instanceof Element
        ? event.target.closest<SVGGElement>("[data-mark]")?.dataset.mark
        : undefined;
    const mark = interaction.marks.find((item) => item.id === markId);
    const { index } = hit;
    let target: Drag["target"];
    if (mark) {
      interaction.selectMark(mark.id);
      target = { kind: "mark", mark };
    } else if (index !== -1) {
      const travel = measure(index);
      if (!travel) return;
      interaction.choose(index);
      const image = event.currentTarget.querySelector<SVGImageElement>(`[data-slot="${index}"] image`);
      target = { kind: "photo", index, cell: interaction.cells[index], travel, image };
    } else return;
    event.preventDefault();
    event.currentTarget.closest<HTMLElement>(".contact-sheet-stage")?.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointer: event.pointerId,
      view: hit.view,
      clientX: event.clientX,
      clientY: event.clientY,
      startX: hit.x,
      startY: hit.y,
      target,
      active: false,
    };
    if (mark) interaction.begin();
  }
  function move(event: Pointer) {
    const active = drag.current;
    if (!active || event.pointerId !== active.pointer || !interaction) return;
    if (
      !active.active &&
      Math.hypot(event.clientX - active.clientX, event.clientY - active.clientY) < distance
    )
      return;
    active.active = true;
    const hit = locate(event, active.view);
    if (!hit) return;
    const dx = hit.x - active.startX,
      dy = hit.y - active.startY;
    const target = active.target;
    if (target.kind === "mark") {
      interaction.moveMark(
        target.mark.id,
        clampUnit(target.mark.x + dx / bounds.width),
        clampUnit(target.mark.y + dy / bounds.height),
      );
      return;
    }
    const { index, cell, travel, image } = target;
    const over = hit.index;
    const previous = destination.current;
    if (over === index) {
      // Direct manipulation has no easing. A fitted photo cannot always
      // move on both axes. When it has no room, show what is being carried.
      if (previous && previous.to !== index) settle();
      const next = panPlacement(cell, travel, dx, dy);
      const x = (next.x - cell.x) * travel.travelX,
        y = (next.y - cell.y) * travel.travelY;
      const revealCarry = interaction.cells.length > 1 && Math.hypot(x, y) * hit.scale < 1.5;
      update(revealCarry ? { from: index, to: index } : undefined);
      if (image) image.setAttribute("transform", `translate(${x} ${y})`);
    } else {
      if (!previous || previous.to === index) image?.removeAttribute("transform");
      update({ from: index, to: over });
    }
    const hint = badge.current;
    if (hint && destination.current) {
      const viewport = hint.parentElement!.getBoundingClientRect();
      const left = event.clientX - viewport.left,
        top = event.clientY - viewport.top;
      const w = over === index ? 84 : 166;
      const x = left + w + 18 > viewport.width ? left - w - 14 : left + 15;
      const y = top + 78 > viewport.height ? top - 70 : top + 14;
      hint.style.transform = `translate3d(${Math.max(4, Math.min(x, viewport.width - w))}px,${Math.max(4, Math.min(y, viewport.height - 59))}px,0)`;
    }
  }
  function finish(event?: Pointer) {
    const active = drag.current;
    if (!active || !interaction || (event && active.pointer !== event.pointerId)) return;
    drag.current = undefined;
    const hit = event && active.active ? locate(event, active.view) : undefined;
    const target = active.target;
    const node = ref.current;
    if (node?.hasPointerCapture(active.pointer)) node.releasePointerCapture(active.pointer);
    const carried = destination.current;
    update();
    if (target.kind === "mark") {
      if (!event) interaction.cancel();
      else interaction.end();
      return;
    }
    if (!carried || carried.to === target.index) target.image?.removeAttribute("transform");
    if (!hit || hit.index < 0) return;
    if (hit.index !== target.index) {
      interaction.swap(target.index, hit.index);
    } else {
      const next = panPlacement(target.cell, target.travel, hit.x - active.startX, hit.y - active.startY);
      if (next.x !== target.cell.x || next.y !== target.cell.y) interaction.move(target.index, next);
    }
  }
  function abort(event: Pointer) {
    if (drag.current?.pointer === event.pointerId) finish();
  }
  useLayoutEffect(() => {
    function key(event: KeyboardEvent) {
      if (!drag.current) return;
      if (event.key === "Escape" || event.key === "Tab") {
        event.preventDefault();
        event.stopImmediatePropagation();
        finish();
      } else if (
        !event.isComposing &&
        (event.ctrlKey ||
          event.metaKey ||
          event.key.startsWith("Arrow") ||
          ["[", "]", "Home", "End", "PageDown", "PageUp", "h", "j", "k", "l", "u"].includes(event.key))
      ) {
        // A second navigation must never retarget an in-progress gesture.
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }
    const cancel = () => finish();
    window.addEventListener("keydown", key, true);
    window.addEventListener("blur", cancel);
    window.addEventListener("resize", cancel);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("resize", cancel);
    };
  });
  return {
    start,
    move,
    finish,
    abort,
    hover,
    badge,
    panning: !!drag.current?.active && (!hover || hover.from === hover.to),
  };
}
