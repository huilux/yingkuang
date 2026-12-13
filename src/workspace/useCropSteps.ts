import { useLayoutEffect, useRef, useState } from "react";
import type { Rect } from "../types";

export type CropStep = {
  rotation: number;
  baseRotation: number;
  bounds: Rect;
  rect: Rect;
  preset: string;
  flipped: boolean;
};

function sameRect(a: Rect, b: Rect) {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}
function equal(a: CropStep, b: CropStep) {
  return (
    a.rotation === b.rotation &&
    a.baseRotation === b.baseRotation &&
    a.preset === b.preset &&
    a.flipped === b.flipped &&
    sameRect(a.rect, b.rect) &&
    sameRect(a.bounds, b.bounds)
  );
}

// Crop is a local transaction. Do not put preview bitmaps, viewport zoom,
// or intermediate pointer positions into the project's undo stack.
export function useCropSteps(step: CropStep, apply: (step: CropStep) => void) {
  const past = useRef<CropStep[]>([]);
  const future = useRef<CropStep[]>([]);
  const saved = useRef(step);
  const editing = useRef(false);
  const [, refresh] = useState(0);

  function begin() {
    editing.current = true;
  }
  function end() {
    if (!editing.current) return;
    editing.current = false;
    // The final pointer movement or a cancelled numeric draft can be in
    // this same React batch. Check the committed state before recording.
    refresh((n) => n + 1);
  }
  function cancel() {
    if (!editing.current) return;
    editing.current = false;
    apply(saved.current);
  }
  useLayoutEffect(() => {
    if (editing.current || equal(saved.current, step)) return;
    if (past.current.length >= 60) past.current.shift();
    past.current.push(saved.current);
    future.current = [];
    saved.current = step;
    refresh((n) => n + 1);
  });

  function travel(redo: boolean) {
    if (editing.current) {
      cancel();
      return;
    }
    const target = (redo ? future : past).current.pop();
    if (!target) return;
    (redo ? past : future).current.push(saved.current);
    saved.current = target;
    apply(target);
    refresh((n) => n + 1);
  }
  return { begin, end, cancel, travel, canUndo: !!past.current.length, canRedo: !!future.current.length };
}
