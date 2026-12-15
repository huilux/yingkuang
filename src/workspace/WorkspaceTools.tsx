import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { FrameCorners, Stack, TextT, Rows } from "@phosphor-icons/react";
import { useTabMarker } from "./motion";
import type { UiPreferences } from "../ui-preferences";

export type Tool = "template" | "frame" | "watermark" | "elements";
const tools = {
  template: { label: "模板", Icon: Stack },
  frame: { label: "相框", Icon: FrameCorners },
  watermark: { label: "水印", Icon: TextT },
  elements: { label: "图层", Icon: Rows },
};

export function WorkspaceTabs<T extends Tool>({
  names,
  value,
  onSelect,
  label,
  vertical = false,
  inactive = false,
  children,
}: {
  names: T[];
  value: T;
  onSelect: (value: T) => void;
  label: string;
  vertical?: boolean;
  inactive?: boolean;
  children?: ReactNode;
}) {
  const tabList = useRef<HTMLDivElement>(null);
  useTabMarker(tabList, inactive ? "" : value, vertical);
  function navigate(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    const index = names.indexOf(value);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? names.length - 1
          : event.key === "ArrowRight" || (vertical && event.key === "ArrowDown")
            ? (index + 1) % names.length
            : event.key === "ArrowLeft" || (vertical && event.key === "ArrowUp")
              ? (index + names.length - 1) % names.length
              : -1;
    if (next < 0) return;
    event.preventDefault();
    event.stopPropagation();
    onSelect(names[next]);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }
  return (
    <div className={vertical ? "tool-rail" : "workspace-tabs"}>
      <div
        ref={tabList}
        className="inspector-tabs"
        role="tablist"
        aria-label={label}
        aria-orientation={vertical ? "vertical" : "horizontal"}
        onKeyDown={navigate}
      >
        {names.map((name) => {
          const { Icon, label } = tools[name];
          return (
            <button
              key={name}
              type="button"
              role="tab"
              id={`tab-${name}`}
              aria-controls={`panel-${name}`}
              aria-selected={!inactive && value === name}
              title={
                name === "elements"
                  ? label
                  : `${label} (${name === "template" ? 1 : name === "frame" ? 2 : 3})`
              }
              tabIndex={value === name ? 0 : -1}
              onClick={() => onSelect(name)}
            >
              <Icon aria-hidden />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
      {children}
    </div>
  );
}

type Dimension = "libraryWidth" | "inspectorWidth" | "filmstripHeight";
const sizes = {
  libraryWidth: { css: "--library-width", label: "左侧面板宽度", min: 180, max: 360, sign: 1 },
  inspectorWidth: { css: "--inspector-width", label: "属性侧栏宽度", min: 280, max: 420, sign: -1 },
  filmstripHeight: { css: "--strip-height", label: "胶片栏高度", min: 64, max: 192, sign: -1 },
};

// Resize the live grid while dragging. Persist preferences once, on release.
export function PanelDivider({
  dimension,
  preferences,
  onSave,
}: {
  dimension: Dimension;
  preferences: UiPreferences;
  onSave: (value: UiPreferences) => void;
}) {
  const drag = useRef<{
    start: number;
    origin: number;
    size: number;
    node: HTMLDivElement;
    host: HTMLElement;
    previous: string;
  } | null>(null);
  const vertical = dimension !== "filmstripHeight";
  const { css, label, min, max, sign } = sizes[dimension];
  const clamp = (value: number) => Math.max(min, Math.min(max, Math.round(value)));
  const measured = (node: HTMLElement) => {
    const parent = node.parentElement!;
    return vertical ? parent.offsetWidth : parent.querySelector<HTMLElement>(".filmstrip-body")!.offsetHeight;
  };
  function finish(save: boolean) {
    const dragState = drag.current;
    if (!dragState) return;
    drag.current = null;
    delete dragState.node.dataset.dragging;
    dragState.node.setAttribute("aria-valuenow", String(save ? dragState.size : dragState.origin));
    dragState.host.style.setProperty(css, dragState.previous);
    if (save && dragState.origin !== dragState.size) onSave({ ...preferences, [dimension]: dragState.size });
  }
  return (
    <div
      className={`divider divider-${dimension}`}
      role="separator"
      tabIndex={0}
      aria-orientation={vertical ? "vertical" : "horizontal"}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={preferences[dimension] ?? 100}
      title={`拖动调整${label}，双击还原`}
      onFocus={(event) => {
        const value = clamp(measured(event.currentTarget));
        event.currentTarget.setAttribute("aria-valuenow", String(value));
      }}
      onDoubleClick={() =>
        onSave({
          ...preferences,
          [dimension]: dimension === "libraryWidth" ? 240 : vertical ? 332 : undefined,
        })
      }
      onKeyDown={(event) => {
        if (event.key === "Escape" && drag.current) {
          event.stopPropagation();
          finish(false);
          return;
        }
        const step = event.shiftKey ? 20 : 4;
        const next =
          event.key === "Home"
            ? min
            : event.key === "End"
              ? max
              : event.key === (vertical ? "ArrowRight" : "ArrowDown")
                ? measured(event.currentTarget) + sign * step
                : event.key === (vertical ? "ArrowLeft" : "ArrowUp")
                  ? measured(event.currentTarget) - sign * step
                  : null;
        if (next === null) return;
        event.preventDefault();
        event.stopPropagation();
        onSave({ ...preferences, [dimension]: clamp(next) });
      }}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        const node = event.currentTarget;
        node.focus({ preventScroll: true });
        const size = measured(node);
        node.dataset.dragging = "";
        node.querySelector("output")!.textContent = `${size} px`;
        const host = node.closest<HTMLElement>(".app-shell")!;
        drag.current = {
          node,
          start: vertical ? event.clientX : event.clientY,
          size,
          origin: size,
          host,
          previous: host.style.getPropertyValue(css),
        };
        node.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const state = drag.current;
        if (!state || !event.isPrimary) return;
        state.size = clamp(state.origin + sign * ((vertical ? event.clientX : event.clientY) - state.start));
        state.host.style.setProperty(css, `${state.size}px`);
        state.node.setAttribute("aria-valuenow", String(state.size));
        state.node.querySelector("output")!.textContent = `${state.size} px`;
      }}
      onPointerUp={() => finish(true)}
      onLostPointerCapture={() => finish(false)}
      onPointerCancel={() => finish(false)}
    >
      <output aria-hidden className="divider-readout" />
    </div>
  );
}
