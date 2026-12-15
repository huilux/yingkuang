import { pixelDetail } from "../pixels";
import { finishPhotoRoute } from "./motion";
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { MagnifyingGlass, X } from "@phosphor-icons/react";
import { gridStep, gridViewport, layoutPhotoGrid } from "../photo-grid-layout";
import type { PhotoAsset } from "../types";
import { directions } from "./commands";
import { pendingRevealTarget, reveal, stopReveal, useSelectionMotion } from "./navigation-motion";
import { PhotoName } from "./PhotoName";

export type GridPosition = {
  active: string; top: number; width: number; height: number; row?: number; rowTop?: number; caption: number;
};

type Props = {
  picking?: boolean;
  scrollMemory?: RefObject<GridPosition | undefined>;
  photos: PhotoAsset[];
  total: number;
  active: string;
  checked: ReadonlySet<string>;
  query: string;
  size: number;
  textScale: number;
  onQuery: (value: string) => void;
  onClear: () => void;
  onActivate: (id: string) => void;
  onCheck: (id: string, extend: boolean) => void;
  onExtend: (from: string, to: string) => void;
  onSelectAll: () => void;
  onEdit: (id: string) => void;
};

// Keep DOM focus on the viewport even when a fast scroll recycles the active row.
export function PhotoGrid({
  picking,
  scrollMemory,
  photos,
  total,
  active,
  checked,
  query,
  size,
  textScale,
  onQuery,
  onClear,
  onActivate,
  onCheck,
  onExtend,
  onSelectAll,
  onEdit,
}: Props) {
  const id = useId();
  const viewport = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const lastView = useRef<GridPosition | undefined>(undefined);
  const [view, setView] = useState({ width: 0, height: 0, top: 0 });
  const caption = Math.ceil(23 * textScale);
  const inset = 12;
  const layout = useMemo(
    () => layoutPhotoGrid(photos, view.width - inset * 2, size, caption),
    [photos, view.width, size, caption],
  );
  const current = useMemo(() => photos.findIndex((p) => p.id === active), [photos, active]);
  const range = gridViewport(layout.rows, view.top, view.height);
  const rows = layout.rows.slice(range.start, range.end);
  const rowIndex = layout.rowOf[current];
  if (rowIndex !== undefined && (rowIndex < range.start || rowIndex >= range.end))
    rows.push(layout.rows[rowIndex]);

  useLayoutEffect(() => {
    const node = viewport.current!;
    const resize = () => {
      const { clientWidth: width, clientHeight: height } = node;
      const top = lastView.current ? node.scrollTop : scrollMemory?.current?.top ?? 0;
      setView((v) => v.width === width && v.height === height && v.top === top ? v : { width, height, top });
    };
    const observer = new ResizeObserver(resize);
    resize();
    observer.observe(node);
    node.focus({ preventScroll: true });
    return () => {
      // Enter can unmount the grid before a keyboard scroll has settled.
      if (scrollMemory && lastView.current) {
        scrollMemory.current = { ...lastView.current, top: pendingRevealTarget(node) ?? node.scrollTop };
      }
      stopReveal(node);
      observer.disconnect();
    };
  }, [scrollMemory]);
  useLayoutEffect(() => {
    if (!view.width) return;
    const node = viewport.current!;
    // Restore only after the spacer has its full height. A checkbox changes
    // the batch without moving the active photo, which may be far offscreen.
    const previous = lastView.current;
    const saved = !previous ? scrollMemory?.current : undefined;
    const row = layout.rows[rowIndex];
    lastView.current = { active, row: rowIndex, rowTop: row?.y, caption, ...view };
    if (saved?.active === active && saved.rowTop === row?.y && saved.caption === caption &&
        saved.width === view.width && saved.height === view.height) {
      node.scrollTop = saved.top;
      return;
    }
    const previousTop = saved?.top ?? node.scrollTop;
    const nearby = previous?.row !== undefined && Math.abs(rowIndex - previous.row) <= 1;
    if (!row) {
      stopReveal(node);
      node.scrollTop = 0;
      return;
    }
    const bottom = row.y + row.height + caption + inset * 2;
    const top = row.y < previousTop ? row.y : Math.max(previousTop, bottom - node.clientHeight);
    reveal(node, "scrollTop", top, nearby);
    setView((v) => (v.top === node.scrollTop ? v : { ...v, top: node.scrollTop }));
  }, [layout, active, rowIndex, caption, view.height, scrollMemory]);
  useSelectionMotion(viewport, active, ".grid-cursor", layout);
  useLayoutEffect(()=>{
    if(!picking && view.width && viewport.current)finishPhotoRoute(viewport.current);
  },[picking,view.width,active,layout]);

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    if (
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      event.altKey ||
      event.target !== event.currentTarget
    )
      return;
    const vim = event.currentTarget.closest('[data-keymap="vim"]');
    const key = vim ? (directions[event.key.toLowerCase()] ?? event.key) : event.key;
    if (event.ctrlKey || event.metaKey) {
      if (event.key.toLowerCase() !== "a") return;
      event.preventDefault();
      event.stopPropagation();
      onSelectAll();
    } else if (["Home", "End", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(key)) {
      event.preventDefault();
      event.stopPropagation();
      const next = gridStep(layout, current, key);
      if (next >= 0 && next !== current) {
        if (event.shiftKey && current >= 0) onExtend(active, photos[next].id);
        onActivate(photos[next].id);
      } else if (next >= 0 && (key === "Home" || key === "End")) {
        const node = event.currentTarget;
        reveal(node, "scrollTop", key === "Home" ? 0 : node.scrollHeight - node.clientHeight, false);
      }
    } else if (event.key === " " || event.key === "Enter" || (vim && key === "v")) {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat || current < 0) return;
      if (event.key === "Enter") onEdit(active);
      else onCheck(active, event.shiftKey);
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      event.stopPropagation();
    }
  }
  return (
    <div className="photo-grid">
      <div className="photo-grid-head">
        <h2>
          {picking ? "选择照片" : "照片总览"}{" "}
          <span>{photos.length === total ? total : `${photos.length} / ${total}`}</span>
        </h2>
        <label className="grid-search">
          <MagnifyingGlass aria-hidden />
          <input
            ref={search}
            type="search"
            aria-label="总览搜索文件名"
            placeholder="搜索文件名"
            value={query}
            onChange={(event) => onQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape" || event.key === "Enter") {
                event.stopPropagation();
                event.preventDefault();
                if (event.key === "Escape" && query) onQuery("");
                else {
                  if (event.key === "Enter" && current < 0 && photos.length) onActivate(photos[0].id);
                  viewport.current?.focus({ preventScroll: true });
                }
              }
            }}
          />
          {query && (
            <button
              type="button"
              aria-label="清空文件名搜索"
              onClick={() => {
                onQuery("");
                search.current?.focus();
              }}
            >
              <X />
            </button>
          )}
        </label>
        <span className="grid-shortcuts">
          <span className="grid-standard-hint">
            {picking ? "点击勾选 · Shift 连选" : "空格勾选 · 双击编辑"}
          </span>
          <span className="grid-vim-hint">
            {picking ? "H J K L 移动 · V 勾选" : "H J K L 移动 · V 勾选 · Enter 编辑"}
          </span>
        </span>
      </div>
      <div
        ref={viewport}
        className="grid-viewport"
        role="grid"
        aria-label={picking ? "选择拼图照片" : "照片总览"}
        tabIndex={0}
        aria-multiselectable
        aria-rowcount={layout.rows.length}
        aria-activedescendant={rowIndex !== undefined ? `${id}-${current}` : undefined}
        onKeyDown={onKey}
        onScroll={(event) => {
          const top = event.currentTarget.scrollTop;
          const next = gridViewport(layout.rows, top, view.height);
          setView((prev) => {
            const before = prev === view ? range : gridViewport(layout.rows, prev.top, prev.height);
            return next.start === before.start && next.end === before.end ? prev : { ...prev, top };
          });
        }}
      >
        {!photos.length ? (
          <div className="grid-none" role="row">
            <div role="gridcell">
              <span>没有符合条件的照片</span>
              <button type="button" className="button secondary" onClick={onClear}>
                清除筛选
              </button>
            </div>
          </div>
        ) : (
          <div className="grid-space" role="presentation" style={{ height: layout.height + inset * 2 }}>
            {rows.map((row) => (
              <div
                key={row.first}
                role="row"
                aria-rowindex={layout.rowOf[row.first] + 1}
                style={{ top: row.y + inset, height: row.height + caption }}
              >
                {row.cells.map((cell, offset) => {
                  const index = row.first + offset;
                  const photo = photos[index];
                  const selected = checked.has(photo.id);
                  const isActive = index === current;
                  return (
                    <div
                      key={photo.id}
                      id={`${id}-${index}`}
                      role="gridcell"
                      aria-selected={selected}
                      aria-current={isActive || undefined}
                      aria-label={photo.fileName}
                      data-photo-context={picking ? undefined : photo.id}
                      className="grid-cell"
                      style={{ left: cell.x + inset, width: cell.width }}
                      title={`${photo.fileName} · ${pixelDetail(photo)} · ${picking ? "点击切换勾选" : "双击进入编辑"}`}
                      onClick={(event) => {
                        viewport.current?.focus({ preventScroll: true });
                        if (picking) {
                          if (event.detail > 1) return;
                          onActivate(photo.id);
                          onCheck(photo.id, event.shiftKey);
                        } else if (event.shiftKey || event.ctrlKey || event.metaKey)
                          onCheck(photo.id, event.shiftKey);
                        else if (!isActive) onActivate(photo.id);
                      }}
                      onDoubleClick={(event) => {
                        if (!picking && !event.shiftKey && !event.ctrlKey && !event.metaKey) onEdit(photo.id);
                      }}
                    >
                      <div className="grid-shot" style={{ height: row.height }}>
                        {isActive && <span aria-hidden className="grid-cursor" />}
                        <img src={photo.thumbnailDataUrl} alt="" decoding="async" draggable={false} />
                        <button
                          type="button"
                          tabIndex={-1}
                          aria-label={`${selected ? "取消勾选" : "勾选"} ${photo.fileName}`}
                          aria-pressed={selected}
                          className="grid-check"
                          onDoubleClick={(event) => event.stopPropagation()}
                          onClick={(event) => {
                            event.stopPropagation();
                            viewport.current?.focus({ preventScroll: true });
                            onCheck(photo.id, event.shiftKey);
                          }}
                        >
                          <span className="check-control" aria-hidden />
                        </button>
                      </div>
                      <span className="grid-name" style={{ height: caption }}>
                        <PhotoName name={photo.fileName} />
                      </span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
