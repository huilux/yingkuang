import { useEffect, useRef, useState } from "react";

export function NumericInput({ label, value, min, max, step = 1, onCommit, onPreview, disabled = false, isValid, normalize, onExit, mixed = false }: {
  label: string; value: number; min?: number; max?: number; step?: number; disabled?: boolean; isValid?: (value: number) => boolean; onCommit: (value: number) => void;
  /** Optional live draft preview; Escape or invalid input restores the value at focus. */
  onPreview?: (value: number) => void;
  normalize?: (value: number) => number;
  /** Restore the caller's editing focus after Enter or Escape, never on blur. */
  onExit?: () => void;
  mixed?: boolean;
}) {
  const [draft, setDraft] = useState(mixed ? "" : String(value));
  const editing = useRef(false);
  const dirty = useRef(false);
  const cancelled = useRef(false);
  const initialValue = useRef(value);
  useEffect(() => { if (!editing.current) setDraft(mixed ? "" : String(value)); }, [value, mixed]);
  function commit() {
    editing.current = false;
    // Focus/blur is not an edit. Preserve imported precision and let a newer
    // external value replace a pristine draft instead of writing the old one.
    if (!cancelled.current && (!dirty.current || (!mixed && draft === String(initialValue.current)))) {
      setDraft(mixed ? "" : String(value));
      return;
    }
    const parsed = Number(draft);
    if (cancelled.current || !draft.trim() || !Number.isFinite(parsed)) {
      const restored = onPreview ? initialValue.current : value;
      setDraft(mixed ? "" : String(restored)); onPreview?.(restored); cancelled.current = false; return;
    }
    const bounded = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, parsed));
    const next = normalize ? normalize(bounded) : bounded;
    if (isValid && !isValid(next)) { const restored = onPreview ? initialValue.current : value; setDraft(mixed ? "" : String(restored)); onPreview?.(restored); return; }
    setDraft(String(next));
    if (next !== value || mixed) onCommit(next);
  }
  return <input className="text-input" type="number" aria-label={label} min={min} max={max} step={step} value={draft} placeholder={mixed ? "多种" : undefined} disabled={disabled}
    onFocus={() => { editing.current = true; dirty.current = false; cancelled.current = false; initialValue.current = value; }} onChange={event => {
      const text = event.currentTarget.value;
      dirty.current = true;
      setDraft(text);
      const next = Number(text);
      if (onPreview && text.trim() && Number.isFinite(next) && next >= (min ?? -Infinity) && next <= (max ?? Infinity) && (!isValid || isValid(next))) onPreview(next);
    }} onBlur={commit}
    onKeyDown={event => {
      // Keep IME candidate keys native, but do not let them reach app shortcuts
      // or the enclosing dialog's Escape handler.
      if (event.nativeEvent.isComposing) { event.stopPropagation(); return; }
      if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); onExit?.(); }
      else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancelled.current = true; event.currentTarget.blur(); onExit?.(); }
    }} />;
}
