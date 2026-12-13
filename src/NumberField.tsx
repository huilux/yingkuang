import { useRef, useState, type InputHTMLAttributes } from "react";

// WebKit's number field can hold "05" even when React receives the number 5.
// Normalize only redundant integer zeroes. Keep 0.5, -0.5 and partial input.
export function numberText(input: HTMLInputElement): string {
  const text = input.value;
  const normalized = text.replace(/^(-?)0+(?=\d)/, "$1");
  if (normalized !== text) input.value = normalized;
  return normalized;
}

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "type" | "onChange" | "onKeyDown"> & {
  value: number;
  onValue: (value: number) => void;
  onRevert?: () => void;
};

// Fields used by live layout and delivery validation deliberately expose
// out-of-range values. An empty edit, however, is never an instruction to
// apply 0. Treat it as a draft until the user types again or leaves the field.
export function NumberField({ value, onValue, onRevert, onFocus, onBlur, ...input }: Props) {
  const [raw, setRaw] = useState<string | null>(null);
  const original = useRef(value);
  const edited = useRef(false);
  const cancel = useRef(false);
  return (
    <input
      {...input}
      type="number"
      step={input.step ?? 1}
      value={raw ?? value}
      onFocus={(event) => {
        original.current = value;
        edited.current = false;
        cancel.current = false;
        setRaw(String(value));
        onFocus?.(event);
      }}
      onChange={(event) => {
        const field = event.currentTarget;
        const text = numberText(field);
        if (field === field.ownerDocument.activeElement || !text) setRaw(text);
        else setRaw(null);
        edited.current = true;
        if (text && Number.isFinite(Number(text))) onValue(Number(text));
      }}
      onBlur={(event) => {
        if (edited.current && (cancel.current || !event.currentTarget.value)) {
          if (onRevert) onRevert();
          else if (value !== original.current) onValue(original.current);
        }
        setRaw(null);
        onBlur?.(event);
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Enter" || event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          cancel.current = event.key === "Escape";
          event.currentTarget.blur();
        }
      }}
    />
  );
}
