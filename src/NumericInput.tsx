import { useRef, useState } from "react";
import { numberText } from "./NumberField";

export function NumericInput({
  label,
  value,
  min,
  max,
  step = 1,
  onCommit,
  onPreview,
  disabled = false,
  isValid,
  normalize,
  onExit,
  mixed = false,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  isValid?: (value: number) => boolean;
  onCommit: (value: number) => void;
  /** Optional live draft preview; Escape or invalid input restores the value at focus. */
  onPreview?: (value: number) => void;
  normalize?: (value: number) => number;
  /** Restore the caller's editing focus after Enter or Escape, never on blur. */
  onExit?: () => void;
  mixed?: boolean;
}) {
  // Outside a text edit the model is the displayed value. Mirroring it in
  // an effect can put the number one frame behind a wheel or slider gesture.
  const [draft, setDraft] = useState<string | null>(null);
  const display = mixed ? "" : String(value);
  const dirty = useRef(false);
  const cancelled = useRef(false);
  const initialValue = useRef(value);
  function commit() {
    const text = draft ?? display;
    setDraft(null);
    const cancel = cancelled.current;
    cancelled.current = false;
    // Focusing an imported number must preserve precision. A pristine draft
    // yields to later external updates when it loses focus.
    if (!cancel && (!dirty.current || (!mixed && text === String(initialValue.current)))) return;
    const parsed = Number(text);
    if (cancel || !text.trim() || !Number.isFinite(parsed)) {
      onPreview?.(initialValue.current);
      return;
    }
    const bounded = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, parsed));
    const next = normalize ? normalize(bounded) : bounded;
    if (isValid && !isValid(next)) {
      onPreview?.(initialValue.current);
      return;
    }
    if (next !== value || mixed) onCommit(next);
  }
  return (
    <input
      className="text-input"
      type="number"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={draft ?? display}
      placeholder={mixed ? "多种" : undefined}
      disabled={disabled}
      onFocus={() => {
        setDraft(display);
        dirty.current = false;
        cancelled.current = false;
        initialValue.current = value;
      }}
      onChange={(event) => {
        const text = numberText(event.currentTarget);
        dirty.current = true;
        setDraft(text);
        const next = Number(text);
        if (
          onPreview &&
          text.trim() &&
          Number.isFinite(next) &&
          next >= (min ?? -Infinity) &&
          next <= (max ?? Infinity) &&
          (!isValid || isValid(next))
        )
          onPreview(next);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        // Keep IME candidate keys native, but do not let them reach app shortcuts
        // or the enclosing dialog's Escape handler.
        if (event.nativeEvent.isComposing) {
          event.stopPropagation();
          return;
        }
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
          onExit?.();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          cancelled.current = true;
          event.currentTarget.blur();
          onExit?.();
        }
      }}
    />
  );
}
