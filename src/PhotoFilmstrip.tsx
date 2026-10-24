import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { CaretDown, CaretUp } from "@phosphor-icons/react";

export function PhotoFilmstrip({ count, imports, selection, actions, notice, children }: {
  count: number;
  imports: ReactNode;
  selection: ReactNode;
  actions: ReactNode;
  notice: ReactNode;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [menuPosition, setMenuPosition] = useState<CSSProperties>({});
  const contentId = useId();
  const root = useRef<HTMLElement>(null);
  function positionMenus() {
    const menu = root.current?.querySelector<HTMLDetailsElement>("details[data-photo-menu][open]");
    const trigger = menu?.querySelector("summary");
    if (!menu || !trigger) return;
    const bounds = trigger.getBoundingClientRect(), width = Math.min(menu.matches(".photo-filters") ? 440 : 208, innerWidth - 32);
    setMenuPosition({
      "--filter-left": `${Math.max(16, Math.min(bounds.right - width, innerWidth - width - 16))}px`,
      "--filter-bottom": `${innerHeight - bounds.top + 8}px`,
      "--filter-max-height": `${Math.max(0, bounds.top - 24)}px`,
    } as CSSProperties);
  }
  useEffect(() => {
    const closeOutside = (event: Event) => {
      if (!(event.target instanceof Node)) return;
      root.current?.querySelectorAll<HTMLDetailsElement>("details[data-photo-menu][open]").forEach(menu => {
        if (!menu.closest("[inert]") && !menu.contains(event.target as Node)) menu.open = false;
      });
    };
    const toggled = (event: Event) => {
      const menu = event.target;
      if (!(menu instanceof HTMLDetailsElement) || !menu.matches("[data-photo-menu]") || !menu.open) return;
      root.current?.querySelectorAll<HTMLDetailsElement>("details[data-photo-menu][open]").forEach(other => { if (other !== menu) other.open = false; });
      positionMenus();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    const resize = new ResizeObserver(positionMenus);
    resize.observe(root.current!);
    const node = root.current!;
    node.addEventListener("toggle", toggled, true);
    window.addEventListener("resize", positionMenus);
    return () => { document.removeEventListener("pointerdown", closeOutside); document.removeEventListener("focusin", closeOutside); resize.disconnect(); node.removeEventListener("toggle", toggled, true); window.removeEventListener("resize", positionMenus); };
  }, []);
  return <section className={`library-panel photo-filmstrip${collapsed ? " collapsed" : ""}`} aria-label="照片批次" ref={root} style={menuPosition} onKeyDown={event => {
    if (event.nativeEvent.isComposing || !(event.target instanceof Element)) return;
    const menu = event.target.closest<HTMLDetailsElement>("details[data-photo-menu]");
    if (!menu) return;
    if (menu.matches(".photo-action-menu") && !event.ctrlKey && !event.metaKey && ["ArrowLeft", "ArrowRight", "Delete", "Backspace"].includes(event.key)) {
      event.preventDefault(); event.stopPropagation(); return;
    }
    const trigger = menu.querySelector("summary");
    if (event.key === "Escape" && menu.open) {
      event.preventDefault(); event.stopPropagation(); menu.open = false; trigger?.focus();
    } else if (menu.matches(".photo-action-menu") && !event.ctrlKey && !event.metaKey && ["ArrowDown", "ArrowUp"].includes(event.key) && trigger?.getAttribute("aria-disabled") !== "true") {
      event.preventDefault(); event.stopPropagation(); menu.open = true;
      const buttons = [...menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
      const index = buttons.indexOf(event.target as HTMLButtonElement);
      const next = index < 0 ? event.key === "ArrowDown" ? 0 : buttons.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
      buttons[next]?.focus();
    }
  }}>
    <div className="filmstrip-toolbar">
      <div className="library-heading"><strong>照片 <em>{count}</em></strong></div>
      {imports}
      <div className="filmstrip-selection">{selection}</div>
      <div className="filmstrip-actions">{actions}</div>
      <button className="filmstrip-toggle" type="button" aria-label={collapsed ? "展开照片条" : "收起照片条"} aria-expanded={!collapsed} aria-controls={contentId} onClick={() => setCollapsed(value => !value)}>{collapsed ? <CaretUp aria-hidden="true" /> : <CaretDown aria-hidden="true" />}</button>
    </div>
    {notice && <div className="filmstrip-notice">{notice}</div>}
    <div className="filmstrip-body" id={contentId} hidden={collapsed}>{children}</div>
  </section>;
}
