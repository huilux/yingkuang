import { useLayoutEffect, useMemo, useRef, type Dispatch, type SetStateAction } from "react";
import { selectPhotoRange, selectVisiblePhotos } from "../photo-filter";
import type { PhotoAsset } from "../types";

type KeyboardRange = { start: string; last: string; original: string[]; result: string[] };

/** Both views operate on the same visible order. A reversing Shift gesture
 * restores previously checked photos rather than inverting them again. */
export function usePhotoSelection(
  visible: readonly PhotoAsset[],
  active: string,
  checked: string[],
  setChecked: Dispatch<SetStateAction<string[]>>,
) {
  const order = useMemo(() => visible.map((photo) => photo.id), [visible]);
  const anchor = useRef<string | undefined>(undefined);
  const range = useRef<KeyboardRange | undefined>(undefined);
  useLayoutEffect(() => {
    anchor.current = undefined;
    range.current = undefined;
  }, [order]);
  useLayoutEffect(() => {
    if (range.current && (range.current.last !== active || range.current.result !== checked)) {
      range.current = undefined;
    }
  }, [active, checked]);

  function toggleChecked(id: string, extend = false) {
    const start = extend ? (anchor.current ?? active) : undefined;
    anchor.current = start && order.includes(start) ? start : id;
    range.current = undefined;
    setChecked((current) => selectPhotoRange(current, order, start, id, !current.includes(id)));
  }

  function extendChecked(from: string, to: string) {
    const previous = range.current;
    const continuing = previous?.last === from && previous.result === checked;
    const start = continuing ? previous.start : from;
    const original = continuing ? previous.original : checked;
    const result = selectPhotoRange(original, order, start, to, true);
    anchor.current = start;
    range.current = { start, last: to, original, result };
    // An asynchronous import can add checks between the key and the update.
    setChecked((current) =>
      current === checked ? result : selectPhotoRange(current, order, start, to, true),
    );
  }

  function selectVisible(mode: "all" | "none" | "invert") {
    anchor.current = undefined;
    range.current = undefined;
    setChecked((current) => selectVisiblePhotos(current, order, mode));
  }

  return { toggleChecked, extendChecked, selectVisible };
}
