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
  const [filterPosition, setFilterPosition] = useState<CSSProperties>({});
  const contentId = useId();
  const root = useRef<HTMLElement>(null);
  function positionFilters() {
    const filters = root.current?.querySelector<HTMLDetailsElement>(".photo-filters");
    const trigger = filters?.querySelector("summary");
    if (!filters?.open || !trigger) return;
    const bounds = trigger.getBoundingClientRect(), width = Math.min(440, innerWidth - 32);
    setFilterPosition({
      "--filter-left": `${Math.max(16, Math.min(bounds.right - width, innerWidth - width - 16))}px`,
      "--filter-bottom": `${innerHeight - bounds.top + 8}px`,
      "--filter-max-height": `${Math.max(0, bounds.top - 24)}px`,
    } as CSSProperties);
  }
  useEffect(() => {
    const closeOutside = (event: Event) => {
      const filters = root.current?.querySelector<HTMLDetailsElement>(".photo-filters");
      if (filters?.closest("[inert]")) return;
      if (event.target instanceof Node && filters && !filters.contains(event.target)) filters.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    const resize = new ResizeObserver(positionFilters);
    resize.observe(root.current!);
    const node = root.current!;
    node.addEventListener("toggle", positionFilters, true);
    window.addEventListener("resize", positionFilters);
    return () => { document.removeEventListener("pointerdown", closeOutside); document.removeEventListener("focusin", closeOutside); resize.disconnect(); node.removeEventListener("toggle", positionFilters, true); window.removeEventListener("resize", positionFilters); };
  }, []);
  return <section className={`library-panel photo-filmstrip${collapsed ? " collapsed" : ""}`} aria-label="照片批次" ref={root} style={filterPosition} onKeyDown={event => {
    const filters = root.current?.querySelector<HTMLDetailsElement>(".photo-filters");
    if (event.key !== "Escape" || event.nativeEvent.isComposing || !filters?.open) return;
    event.preventDefault(); event.stopPropagation(); filters.open = false;
    filters.querySelector("summary")?.focus();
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
