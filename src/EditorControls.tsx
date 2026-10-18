import { useId, useRef } from "react";
import { NumericInput } from "./NumericInput";

export function SliderRow({
  label,
  value,
  min,
  max,
  step = 1,
  suffix = "",
  onChange,
  onStart,
  onEnd,
  mixed = false,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (value: number) => void;
  onStart?: () => void;
  onEnd?: () => void;
  mixed?: boolean;
}) {
  const rangeId = useId();
  const range = useRef<HTMLInputElement>(null);
  return (
    <div className="field slider-field">
      <div className="field-heading">
        <label htmlFor={rangeId}>{label}</label>
        <span className="slider-value">
          <NumericInput label={`${label}数值`} value={value} min={min} max={max} step={step} mixed={mixed}
            onExit={() => range.current?.focus({ preventScroll: true })}
            normalize={next => Math.min(max, Math.max(min, Number((min + Math.round((next - min) / step) * step).toFixed(10))))}
            onCommit={next => { onStart?.(); onChange(next); onEnd?.(); }} />
          {suffix && <span>{suffix}</span>}
        </span>
      </div>
      <input
        id={rangeId}
        ref={range}
        aria-label={label}
        aria-valuetext={mixed ? "多种数值，调整后统一" : undefined}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onPointerDown={onStart}
        onPointerUp={onEnd}
        onPointerCancel={onEnd}
        onBlur={onEnd}
        onKeyDown={event => { if (event.key.startsWith("Arrow") || ["Home", "End", "PageUp", "PageDown"].includes(event.key)) onStart?.(); }}
        onKeyUp={onEnd}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
      />
    </div>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="field segmented-field">
      <legend>{label}</legend>
      <div className="segmented">
        {options.map((option) => (
          <button className={value === option.value ? "selected" : ""} key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}>
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
