import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { FilmstripLayoutPicker } from "./workspace/FilmstripLayoutPicker";
import type { FilmstripLayout } from "./ui-preferences";
import { prepareReframe } from "./workspace/motion";
import type { FilmstripSide } from "./photo-list-window";
import { ArrowLeft, ArrowRight, CaretLeft, CaretRight, CaretUp, Crosshair, FilmStrip, GridFour, Minus, Plus } from "@phosphor-icons/react";

export function PhotoFilmstrip({
  count,
  layout,
  showLibrary,
  onLayout,
  multipleIncoming,
  locateRequest,
  onLocate,
  outsideFilter,
  controls,
  selection,
  filters,
  actions,
  notice,
  children,
  divider,
  onSelectVisible,
  onRemoveHint,
  overview,
  onOverview,
  size,
  onSize,
  focused,
  navigation,
}: {
  count: number;
  layout: FilmstripLayout;
  showLibrary: boolean;
  onLayout: (layout: FilmstripLayout) => void;
  multipleIncoming: boolean;
  locateRequest: number;
  onLocate: () => void;
  outsideFilter: boolean;
  divider: ReactNode;
  onSelectVisible: () => void;
  onRemoveHint: () => void;
  controls: ReactNode;
  overview: boolean;
  focused: boolean;
  navigation: ReactNode;
  size: number;
  onSize: (value: number) => void;
  onOverview: (value: boolean) => void;
  selection: ReactNode;
  filters: ReactNode;
  actions: ReactNode;
  notice: ReactNode;
  children: (onPositionChange: (side: FilmstripSide) => void) => ReactNode;
}) {
  const [manualCollapse, setManualCollapse] = useState<boolean>();
  const collapsed = overview || (manualCollapse ?? (count === 1 && !multipleIncoming));
  const [side, setSide] = useState<FilmstripSide>("visible");
  const offscreen = !outsideFilter && side !== "visible";
  const LocateIcon = offscreen ? (side === "left" ? ArrowLeft : ArrowRight) : Crosshair;
  const root = useRef<HTMLElement>(null);
  const lastLocate = useRef(locateRequest);
  useLayoutEffect(() => {
    if (lastLocate.current === locateRequest) return;
    lastLocate.current = locateRequest;
    if (collapsed) {
      prepareReframe(root.current);
      setManualCollapse(false);
    }
  }, [locateRequest, collapsed]);
  const [menuPosition, setMenuPosition] = useState<CSSProperties>({});
  const contentId = useId();
  const layoutMenu = useRef<HTMLDetailsElement>(null);
  function positionMenus() {
    const menu = root.current?.querySelector<HTMLDetailsElement>("details[data-photo-menu][open]");
    const trigger = menu?.querySelector("summary");
    if (!menu || !trigger) return;
    const bounds = trigger.getBoundingClientRect();
    const width = menu.querySelector<HTMLElement>(".photo-action-options, .photo-filter-popover")!.offsetWidth;
    const left = menu === layoutMenu.current ? root.current!.getBoundingClientRect().left + 8 : bounds.right - width;
    setMenuPosition({
      "--filter-left": `${Math.max(12, Math.min(left, innerWidth - width - 12))}px`,
      "--filter-bottom": `${innerHeight - bounds.top + 8}px`,
      "--filter-max-height": `${Math.max(0, bounds.top - 24)}px`,
    } as CSSProperties);
  }
  useEffect(() => {
    const closeOutside = (event: Event) => {
      if (!(event.target instanceof Node)) return;
      root.current?.querySelectorAll<HTMLDetailsElement>("details[data-photo-menu][open]").forEach((menu) => {
        if (!menu.closest("[inert]") && !menu.contains(event.target as Node)) menu.open = false;
      });
    };
    const toggled = (event: Event) => {
      const menu = event.target;
      if (!(menu instanceof HTMLDetailsElement) || !menu.matches("[data-photo-menu]") || !menu.open) return;
      root.current
        ?.querySelectorAll<HTMLDetailsElement>("details[data-photo-menu][open]")
        .forEach((other) => {
          if (other !== menu) other.open = false;
        });
      positionMenus();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    const resize = new ResizeObserver(positionMenus);
    resize.observe(root.current!);
    const node = root.current!;
    node.addEventListener("toggle", toggled, true);
    window.addEventListener("resize", positionMenus);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      resize.disconnect();
      node.removeEventListener("toggle", toggled, true);
      window.removeEventListener("resize", positionMenus);
    };
  }, []);
  return (
    <section
      className={`library-panel photo-filmstrip${collapsed ? " collapsed" : ""}`}
      aria-label={overview ? "照片批次" : "胶片栏"}
      ref={root}
      style={menuPosition}
      onKeyDown={(event) => {
        if (
          event.nativeEvent.isComposing ||
          !(event.target instanceof Element) ||
          event.target.closest(".canvas-toolbar")
        )
          return;
        if (!event.target.closest("input, textarea, select, [role=combobox], [contenteditable=true]")) {
          if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "a") {
            event.stopPropagation();
            event.preventDefault();
            onSelectVisible();
            return;
          }
          if (event.key === "Delete" || event.key === "Backspace") {
            event.stopPropagation();
            event.preventDefault();
            onRemoveHint();
            return;
          }
        }
        const menu = event.target.closest<HTMLDetailsElement>("details[data-photo-menu]");
        if (!menu) return;
        const horizontal = menu === layoutMenu.current && menu.open &&
          (event.key === "ArrowLeft" || event.key === "ArrowRight");
        if (
          !horizontal && menu.matches(".photo-action-menu") &&
          !event.ctrlKey &&
          !event.metaKey &&
          ["ArrowLeft", "ArrowRight", "Delete", "Backspace"].includes(event.key)
        ) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        const trigger = menu.querySelector("summary");
        if (event.key === "Escape" && menu.open) {
          event.preventDefault();
          event.stopPropagation();
          menu.open = false;
          trigger?.focus();
        } else if (
          menu.matches(".photo-action-menu") &&
          !event.ctrlKey &&
          !event.metaKey &&
          (horizontal || ["ArrowDown", "ArrowUp"].includes(event.key)) &&
          trigger?.getAttribute("aria-disabled") !== "true"
        ) {
          event.preventDefault();
          event.stopPropagation();
          menu.open = true;
          const buttons = [...menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
          const index = buttons.indexOf(event.target as HTMLButtonElement);
          const forward = event.key === "ArrowDown" || event.key === "ArrowRight";
          const next =
            index < 0
              ? forward
                ? 0
                : buttons.length - 1
              : (index + (forward ? 1 : -1) + buttons.length) % buttons.length;
          buttons[next]?.focus();
        }
      }}
    >
      {!collapsed && !focused && divider}
      {notice && <div className="filmstrip-notice">{notice}</div>}
      <div className="filmstrip-body" id={contentId} hidden={collapsed || focused}>
        {!overview && children(setSide)}
      </div>
      <div className="strip-command">
        <div className="filmstrip-toolbar">
          <div className="library-heading">
            <button
              type="button"
              className="view-switch"
              aria-label="照片总览"
              title={overview ? "返回逐张编辑 (D)" : "照片总览 (G)"}
              aria-pressed={overview}
              onClick={() => onOverview(!overview)}
            >
              <GridFour aria-hidden weight="fill" />
              <span>总览</span>
            </button>
            {!overview && (
              <button
                className="filmstrip-toggle"
                type="button"
                title={collapsed ? "展开胶片栏" : "收起胶片栏"}
                aria-label={collapsed ? "展开胶片栏" : "收起胶片栏"}
                aria-expanded={!collapsed}
                aria-controls={contentId}
                onClick={(event) => {
                  prepareReframe(event.currentTarget);
                  setManualCollapse(!collapsed);
                }}
              >
                <FilmStrip aria-hidden />
              </button>
            )}
            {!collapsed && !focused && (
              <details ref={layoutMenu} className="photo-action-menu strip-layout-menu" data-photo-menu>
                <summary aria-label="胶片栏布局" title="胶片栏布局"><CaretUp aria-hidden /></summary>
                <div className="photo-action-options">
                  <FilmstripLayoutPicker
                    value={layout}
                    showLibrary={showLibrary}
                    onChange={next => {
                      const menu = layoutMenu.current!;
                      menu.open = false;
                      menu.querySelector("summary")?.focus({ preventScroll: true });
                      if (next !== layout) {
                        prepareReframe(menu);
                        onLayout(next);
                      }
                    }}
                  />
                </div>
              </details>
            )}
            {!collapsed && !focused && (count > 1 || outsideFilter) && (
              <button
                type="button"
                className="locate-current"
                aria-label="定位当前照片"
                aria-keyshortcuts="."
                aria-controls={contentId}
                data-position={outsideFilter ? "filtered" : side}
                title={outsideFilter ? "当前照片在筛选外，查看定位选项" :
                  `在胶片栏中定位当前照片 (.)${offscreen ? (side === "left" ? " · 位于左侧" : " · 位于右侧") : ""}`}
                onClick={onLocate}
              >
                <LocateIcon aria-hidden />
                <span>定位当前</span>
              </button>
            )}
            <em className="visually-hidden">{count}</em>
          </div>
          {filters}
          {selection && <div className="filmstrip-selection">{selection}</div>}
          <div className="filmstrip-actions">{actions}</div>
        </div>
        {overview ? (
          <div className="grid-zoom">
            <button
              type="button"
              aria-label="缩小缩略图"
              disabled={size <= 100}
              onClick={() => onSize(Math.max(100, size - 24))}
            >
              <Minus />
            </button>
            <input
              type="range"
              value={size}
              min={100}
              max={340}
              step={1}
              aria-label="总览缩略图高度"
              onChange={(event) => onSize(Number(event.currentTarget.value))}
            />
            <button
              type="button"
              aria-label="放大缩略图"
              disabled={size >= 340}
              onClick={() => onSize(Math.min(340, size + 24))}
            >
              <Plus />
            </button>
            <button
              type="button"
              title="逐张编辑 (D)"
              className="open-detail"
              onClick={() => onOverview(false)}
            >
              返回编辑
            </button>
          </div>
        ) : null}
        {navigation}
        {controls}
      </div>
    </section>
  );
}

// When the strip is tucked away, stepping and checking remain one click
// away. These controls always follow the same ordering as [ and ].
export function FocusNavigation({
  count,
  index,
  filtered,
  checked,
  onMove,
  onCheck,
}: {
  count: number;
  index: number;
  filtered: boolean;
  checked: boolean;
  onMove: (direction: "previous" | "next") => void;
  onCheck: () => void;
}) {
  return (
    <div className="focus-navigation" role="group" aria-label="专注选片">
      <button
        type="button"
        title="上一张 ([)"
        aria-label="上一张照片"
        disabled={!count || index === 0}
        onClick={() => onMove("previous")}
      >
        <CaretLeft />
      </button>
      <span title={filtered ? "按胶片栏的当前顺序浏览" : "按项目顺序浏览"}>
        {index < 0 ? "筛选外" : `${filtered ? "当前列表 " : ""}${index + 1} / ${count}`}
      </span>
      <button
        type="button"
        title="下一张 (])"
        aria-label="下一张照片"
        disabled={!count || index === count - 1}
        onClick={() => onMove("next")}
      >
        <CaretRight />
      </button>
      <button
        type="button"
        aria-label="勾选当前照片"
        aria-pressed={checked}
        title={checked ? "取消勾选当前照片 (V)" : "勾选当前照片 (V)"}
        onClick={onCheck}
      >
        <span className="check-control" aria-hidden />
      </button>
    </div>
  );
}
