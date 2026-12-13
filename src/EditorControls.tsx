import { useId, useRef, type CSSProperties } from "react";
import { ArrowCounterClockwise } from "@phosphor-icons/react";
import { useSelectionMotion } from "./workspace/navigation-motion";
import { NumericInput } from "./NumericInput";

export function rangeStyle(value: number, min: number, max: number): CSSProperties {
  const percent = Math.max(0, Math.min(100, ((value - min) / (max - min || 1)) * 100));
  return { "--filled": `${percent}%` } as CSSProperties;
}

export function SliderRow({
  label,
  displayLabel,
  value,
  min,
  max,
  step = 1,
  suffix = "",
  onChange,
  onStart,
  onEnd,
  resetValue,
  mixed = false,
}: {
  label: string;
  displayLabel?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (value: number) => void;
  onStart?: () => void;
  onEnd?: () => void;
  resetValue?: number;
  mixed?: boolean;
}) {
  const rangeId = useId();
  const range = useRef<HTMLInputElement>(null);
  const drag = useRef<{ id: number; start: number; before: number; last: number } | null>(null);
  const changed = resetValue !== undefined && Math.abs(value - resetValue) > 1e-8;
  const reset = () => {
    if (!changed) return;
    onStart?.();
    onChange(resetValue);
    onEnd?.();
  };
  function finish(cancel: boolean) {
    const state = drag.current;
    if (!state) return;
    drag.current = null;
    if (cancel && state.before !== state.last) onChange(state.before);
    onEnd?.();
  }
  return (
    <div className="field slider-field">
      <div className="field-heading">
        <label
          htmlFor={rangeId}
          className={resetValue === undefined ? undefined : "scrub-label"}
          title={resetValue === undefined ? undefined : `左右拖动调节，双击恢复模板值 ${resetValue}${suffix}`}
          onMouseDown={(event) => {
            if (resetValue !== undefined) event.preventDefault();
          }}
          onDoubleClick={reset}
          onPointerDown={(event) => {
            if (
              resetValue === undefined ||
              !event.isPrimary ||
              event.button !== 0 ||
              range.current?.matches(":disabled")
            )
              return;
            range.current?.focus({ preventScroll: true });
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { id: event.pointerId, start: event.clientX, before: value, last: value };
            onStart?.();
          }}
          onPointerMove={(event) => {
            const state = drag.current;
            if (!state || state.id !== event.pointerId) return;
            const steps = Math.round((event.clientX - state.start) / 2);
            const next = !steps
              ? state.before
              : Math.min(max, Math.max(min, Number((state.before + steps * step).toFixed(8))));
            if (next === state.last) return;
            state.last = next;
            onChange(next);
          }}
          onPointerUp={() => finish(false)}
          onLostPointerCapture={() => finish(true)}
          onPointerCancel={() => finish(true)}
        >
          {displayLabel ?? label}
        </label>
        {changed && (
          <button
            type="button"
            className="reset-slider"
            aria-label={`恢复${label}的模板值`}
            title={`恢复到模板值 ${resetValue}${suffix}`}
            onClick={() => {
              reset();
              range.current?.focus({ preventScroll: true });
            }}
          >
            <ArrowCounterClockwise aria-hidden />
          </button>
        )}
        <span className="slider-value">
          <NumericInput
            label={`${label}数值`}
            value={value}
            min={min}
            max={max}
            step={step}
            mixed={mixed}
            onExit={() => range.current?.focus({ preventScroll: true })}
            normalize={(next) =>
              Math.min(max, Math.max(min, Number((min + Math.round((next - min) / step) * step).toFixed(10))))
            }
            onCommit={(next) => {
              onStart?.();
              onChange(next);
              onEnd?.();
            }}
          />
          {suffix && <span>{suffix}</span>}
        </span>
      </div>
      <input
        id={rangeId}
        style={rangeStyle(value, min, max)}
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
        onBlur={() => {
          if (drag.current) finish(false);
          else onEnd?.();
        }}
        onKeyDown={(event) => {
          if (
            !event.nativeEvent.isComposing &&
            !event.ctrlKey &&
            !event.altKey &&
            !event.metaKey &&
            event.currentTarget.closest('[data-keymap="vim"]')
          ) {
            const key = event.key.toLowerCase();
            if (key === "j" || key === "k") {
              const scope = event.currentTarget.closest(
                '[role="tabpanel"], .selected-layer-panel, .contact-settings-scroll',
              );
              const sliders = Array.from(
                scope?.querySelectorAll<HTMLInputElement>("input[type=range]:not(:disabled)") ?? [],
              ).filter((node) => node.getClientRects().length);
              const index = sliders.indexOf(event.currentTarget);
              event.preventDefault();
              event.stopPropagation();
              sliders[index + (key === "j" ? 1 : -1)]?.focus();
              return;
            }
            if (key === "h" || key === "l") {
              event.preventDefault();
              event.stopPropagation();
              const delta = step * (key === "h" ? -1 : 1) * (event.shiftKey ? 10 : 1);
              onStart?.();
              onChange(Math.max(min, Math.min(max, Number((value + delta).toFixed(8)))));
              return;
            }
          }
          if (drag.current && event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            finish(true);
          } else if (
            event.key.startsWith("Arrow") ||
            ["Home", "End", "PageUp", "PageDown"].includes(event.key)
          )
            onStart?.();
        }}
        onKeyUp={() => {
          if (!drag.current) onEnd?.();
        }}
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
  const container = useRef<HTMLDivElement>(null);
  useSelectionMotion(container, value, ".segment-fill");
  return (
    <fieldset className="field segmented-field">
      <legend>{label}</legend>
      <div className="segmented" ref={container}>
        {options.map((option) => (
          <button
            className={value === option.value ? "selected" : ""}
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
          >
            {option.value === value && <span aria-hidden className="segment-fill" />}
            <span className="segment-name">{option.label}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}
