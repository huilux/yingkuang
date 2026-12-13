import { useRef, useState } from "react";
import { defaultContactSheet } from "../contact-sheet";
import { gridFor, type CollageDraft } from "./geometry";
import type { ReviewSets } from "../photo-scope";

export function initialComposition(sets: ReviewSets): CollageDraft {
  const range = sets.selected.length ? "selected" : "all";
  return {
    range,
    layout: { ...defaultContactSheet(), ...gridFor(sets[range].length), useTemplate: true, fit: "contain" },
    placements: {},
    marks: [],
  };
}

// History contains only keys, numbers and editable text, never photos, encoded
// bitmaps or the signature. A drag, typing burst or resize is a single change.
export function useComposition(initial: () => CollageDraft, commit: (value: CollageDraft) => void) {
  const [state, setState] = useState(() => ({ value: initial(), canUndo: false, canRedo: false }));
  const current = useRef(state.value);
  const before = useRef<CollageDraft | undefined>(undefined);
  const past = useRef<CollageDraft[]>([]),
    future = useRef<CollageDraft[]>([]);
  // Leaving a draft parks its local undo stack for this open editor. Keep
  // two full stacks' worth of inactive steps, evicting the oldest visit first.
  const parked = useRef(new Map<string, { past: CollageDraft[]; future: CollageDraft[] }>());
  function show(next: CollageDraft) {
    current.current = next;
    setState({ value: next, canUndo: past.current.length > 0, canRedo: future.current.length > 0 });
  }
  function remember(previous: CollageDraft) {
    if (past.current.length === 60) past.current.shift();
    past.current.push(previous);
    future.current = [];
  }
  function update(patch: Partial<CollageDraft>) {
    const last = current.current,
      next = { ...last, ...patch };
    if (!before.current) {
      if (JSON.stringify(last) === JSON.stringify(next)) return;
      remember(last);
      commit(next);
    }
    show(next);
  }
  function begin() {
    before.current ??= current.current;
  }
  function end() {
    const previous = before.current;
    before.current = undefined;
    if (!previous || previous === current.current) return;
    if (JSON.stringify(previous) !== JSON.stringify(current.current)) {
      remember(previous);
      commit(current.current);
    }
    show(current.current);
  }
  function cancel() {
    const previous = before.current;
    before.current = undefined;
    if (previous) show(previous);
  }
  function travel(redo: boolean) {
    end();
    const value = (redo ? future : past).current.pop();
    if (!value) return;
    (redo ? past : future).current.push(current.current);
    show(value);
    commit(value);
  }
  function replace(value: CollageDraft, from?: string, to?: string) {
    before.current = undefined;
    const pool = parked.current;
    const restored = to ? pool.get(to) : undefined;
    if (to) pool.delete(to);
    if (from && (past.current.length || future.current.length)) {
      pool.set(from, { past: past.current, future: future.current });
      let steps = 0;
      for (const [id, stack] of Array.from(pool).reverse()) {
        steps += stack.past.length + stack.future.length;
        if (steps > 120) pool.delete(id);
      }
    }
    past.current = restored?.past ?? [];
    future.current = restored?.future ?? [];
    show(value);
  }
  return {
    ...state,
    live: !!before.current,
    replace,
    update,
    begin,
    end,
    cancel,
    travel,
    latest: () => current.current,
  };
}
export type CompositionHistory = ReturnType<typeof useComposition>;
