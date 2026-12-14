import { useTemplateMotion } from "./panel-motion";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  CaretDown,
  Check,
  Copy,
  DotsThree,
  FloppyDisk,
  GridFour,
  MagnifyingGlass,
  Rows,
  SquaresFour,
  Stack,
  Star,
  X,
} from "@phosphor-icons/react";
import { SelectControl } from "../SelectControl";
import { TemplatePreview, TemplatePreviewRetry, TemplatePreviewScope } from "../TemplatePreview";
import {
  categoryLabel,
  effectiveTemplateCategory,
  filterAndSortTemplates,
  templateCategories,
} from "../template-organization";
import { CURATED_SOURCE_ID, sourceDisplayName, type SourceState } from "../template-sources";
import type { PhotoAsset, TemplateCategory, TemplateRecord } from "../types";

export type TemplateView = {
  source: "all" | "favorites" | "builtin" | "curated" | "personal" | `source:${string}`;
  rows: boolean;
};
type TemplateProps = {
  view: TemplateView;
  onView: (view: TemplateView) => void;
  onAdjust: () => void;

  templates: TemplateRecord[];
  sources?: readonly SourceState[];
  activeId: string;
  defaultId: string;
  photo: PhotoAsset;
  selected: number;
  modified: boolean;
  favorites?: readonly string[];
  recent?: readonly string[];
  onToggleFavorite?: (id: string) => void;
  onManage: () => void;
  onApply: (template: TemplateRecord) => void;
  onBatch: (template: TemplateRecord) => void;
  onDefault: (id: string) => void;
  onUpdate: () => void;
  onSave: () => void;
};

export function TemplateSummary({
  photo,
  template,
  modified,
  onBrowse,
  onSave,
}: {
  photo: PhotoAsset;
  template?: TemplateRecord;
  modified: boolean;
  onBrowse: () => void;
  onSave: () => void;
}) {
  return (
    <div className="template-summary">
      <button type="button" className="current-template" onClick={onBrowse} title="浏览模板">
        {template ? (
          <TemplatePreview
            template={template}
            photo={photo}
            className="style-swatch"
            maxSize={140}
            fallback={<Stack aria-hidden />}
          />
        ) : (
          <Stack aria-hidden />
        )}
        <span>
          <strong title={template?.name}>{template?.name ?? "自定义排版"}</strong>
          <small className="template-photo-state">{modified ? "已调整" : "当前模板"}</small>
        </span>
        <CaretDown aria-hidden />
      </button>
      <button
        type="button"
        className="save-as-template"
        aria-label="另存为模板"
        title="将当前排版另存为模板"
        onClick={onSave}
      >
        <FloppyDisk aria-hidden />
        另存
      </button>
    </div>
  );
}

function TemplateMenu(props: TemplateProps) {
  const menu = useRef<HTMLDetailsElement>(null);
  const active = props.templates.find((item) => item.id === props.activeId);
  function hide(focus = false) {
    if (!menu.current?.open) return;
    menu.current.open = false;
    if (focus) menu.current.querySelector("summary")?.focus({ preventScroll: true });
  }
  useEffect(() => {
    const outside = (e: Event) => {
      if (
        e.target instanceof Element &&
        !menu.current?.contains(e.target) &&
        !e.target.closest(".select-menu")
      )
        hide();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, []);
  return (
    <details
      className="template-menu"
      ref={menu}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.defaultPrevented) return;
        if (event.key === "Escape" && menu.current?.open) {
          event.preventDefault();
          event.stopPropagation();
          hide(true);
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.open = true;
          const buttons = [
            ...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
          ];
          const next = buttons.indexOf(event.target as HTMLButtonElement);
          buttons[
            next < 0
              ? event.key === "ArrowDown"
                ? 0
                : buttons.length - 1
              : (next + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length
          ]?.focus();
        }
      }}
    >
      <summary title="模板操作与默认设置" aria-label="模板操作">
        <DotsThree weight="bold" />
      </summary>
      <div className="template-options">
        <div className="template-current-line">
          <strong title={active?.name}>{active?.name ?? "自定义排版"}</strong>
          <span className="template-photo-state">{props.modified ? "已调整" : "当前模板"}</span>
        </div>
        <button
          type="button"
          disabled={!active || !!active.sourceId}
          onClick={() => {
            hide(true);
            props.onUpdate();
          }}
          title={
            active?.sourceId === CURATED_SOURCE_ID
              ? "内置精选模板为只读，请另存为我的模板"
              : active?.sourceId
                ? "外部源模板为只读，请另存为我的模板"
                : "只更新当前方向，不改动其他照片"
          }
        >
          <FloppyDisk />
          更新原模板
        </button>
        <button
          type="button"
          onClick={() => {
            hide(true);
            props.onSave();
          }}
        >
          <Copy />
          另存为模板
        </button>
        {!!props.selected && active && (
          <button
            type="button"
            onClick={() => {
              hide(true);
              props.onBatch(active);
            }}
          >
            <Stack />
            套用原模板到已勾选 {props.selected} 张
          </button>
        )}
        <label className="library-template-select">
          <span>新照片默认模板</span>
          <SelectControl
            aria-label="新照片使用模板"
            value={props.defaultId}
            onChange={(event) => props.onDefault(event.currentTarget.value)}
          >
            {props.templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
              </option>
            ))}
          </SelectControl>
          <small>仅影响之后导入的照片</small>
        </label>
      </div>
    </details>
  );
}

function navigateTemplates(event: KeyboardEvent<HTMLDivElement>) {
  if (
    event.defaultPrevented ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.nativeEvent.isComposing
  )
    return;
  const cards = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(".template-card")];
  const index = cards.indexOf(event.target as HTMLButtonElement);
  if (index < 0) return;
  const columns =
    cards.length > 1 && cards[0].getBoundingClientRect().top === cards[1].getBoundingClientRect().top ? 2 : 1;
  const vim = event.currentTarget.closest('[data-keymap="vim"]');
  const delta: Record<string, number> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -columns,
    ArrowDown: columns,
    Home: -index,
    End: cards.length - 1 - index,
  };
  if (vim) Object.assign(delta, { h: -1, j: columns, k: -columns, l: 1 });
  if (delta[event.key] === undefined) return;
  event.preventDefault();
  event.stopPropagation();
  cards[Math.max(0, Math.min(cards.length - 1, index + delta[event.key]))].focus();
}

const emptySources: readonly SourceState[] = [];

export function TemplateBrowser(props: TemplateProps) {
  const { source: rawSource, rows } = props.view;
  const list = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<TemplateCategory | "all">("all");

  const sourceList = props.sources ?? emptySources;
  const source = useMemo(() => {
    if (rawSource.startsWith("source:")) {
      const sourceId = rawSource.slice("source:".length);
      if (!sourceList.some((item) => item.config.enabled && item.config.id === sourceId)) {
        return "all" as const;
      }
    }
    return rawSource;
  }, [rawSource, sourceList]);
  useEffect(() => {
    if (source !== rawSource) props.onView({ ...props.view, source });
  }, [source, rawSource, props.view, props.onView]);
  const sourceNames = useMemo(
    () => Object.fromEntries(sourceList.map((item) => [item.config.id, item.config.name])),
    [sourceList],
  );
  const favSet = useMemo(() => new Set(props.favorites ?? []), [props.favorites]);
  const scope = source === "builtin" ? "official" : source;
  const entries = useMemo(
    () =>
      filterAndSortTemplates(props.templates, {
        scope,
        category,
        query,
        favorites: props.favorites,
        recent: props.recent,
        prioritizeFavorites: source === "all",
        sourceNames,
      }),
    [props.templates, scope, category, query, props.favorites, props.recent, source, sourceNames],
  );

  useLayoutEffect(() => {
    const node = list.current?.querySelector<HTMLElement>(".active");
    if (!node || !list.current) return;
    const bounds = list.current.getBoundingClientRect();
    const card = node.getBoundingClientRect();
    if (card.top < bounds.top || card.bottom > bounds.bottom)
      list.current.scrollTop += card.top - bounds.top - (bounds.height - card.height) / 2;
  }, [props.activeId, source, rows]);

  const filterActive = query.trim().length > 0 || category !== "all";
  const showFilterStrip = searchOpen || filterActive || props.templates.length > 10;
  const prepare = useTemplateMotion(list, rows, `${source}:${category}:${query}`);

  function toggleSearch() {
    if (searchOpen && filterActive) {
      setQuery("");
      setCategory("all");
      setSearchOpen(false);
      return;
    }
    const next = !searchOpen;
    setSearchOpen(next);
    if (next) requestAnimationFrame(() => searchInput.current?.focus());
  }

  return (
    <TemplatePreviewScope>
      <section
        className="template-section"
        id="panel-template"
        role="tabpanel"
        aria-labelledby="tab-template"
      >
        <div className="template-toolbar">
          <SelectControl
            aria-label="模板来源"
            value={source}
            onChange={(event) => {
              prepare();
              props.onView({ source: event.currentTarget.value as typeof source, rows });
            }}
          >
            <option value="all">全部模板</option>
            <option value="favorites">我的收藏</option>
            <option value="builtin">官方模板</option>
            <option value="curated">精选扩展库</option>
            <option value="personal">我的模板</option>
            {sourceList
              .filter((item) => item.config.enabled)
              .map((item) => (
                <option key={item.config.id} value={`source:${item.config.id}`}>
                  源：{item.config.name}
                </option>
              ))}
          </SelectControl>
          <button
            className={`template-search-toggle${showFilterStrip && filterActive ? " is-active" : ""}`}
            type="button"
            aria-pressed={searchOpen || filterActive}
            title={searchOpen ? "收起模板搜索" : "搜索与分类筛选"}
            aria-label="搜索模板"
            onClick={toggleSearch}
          >
            <MagnifyingGlass aria-hidden />
          </button>
          <button
            className="template-view"
            type="button"
            aria-pressed={rows}
            title={rows ? "缩略图视图" : "列表视图"}
            aria-label="模板列表视图"
            onClick={() => {
              prepare();
              props.onView({ source, rows: !rows });
            }}
          >
            {rows ? <GridFour aria-hidden /> : <Rows aria-hidden />}
          </button>
          <button className="template-manage-link" title="管理模板库" type="button" onClick={props.onManage}>
            <SquaresFour aria-hidden />
            <span className="visually-hidden">管理模板库</span>
          </button>
          <TemplateMenu {...props} />
        </div>
        {showFilterStrip && (
          <div className="template-browser-filter">
            <div className="template-browser-search">
              <MagnifyingGlass aria-hidden />
              <input
                ref={searchInput}
                type="search"
                aria-label="筛选模板"
                placeholder="搜索名称或标签…"
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    event.stopPropagation();
                    if (query) setQuery("");
                    else setSearchOpen(false);
                  }
                }}
              />
              {query && (
                <button type="button" aria-label="清空模板搜索" onClick={() => setQuery("")}>
                  <X />
                </button>
              )}
            </div>
            <SelectControl
              aria-label="模板风格分类"
              value={category}
              onChange={(event) => {
                prepare();
                setCategory(event.currentTarget.value as TemplateCategory | "all");
              }}
            >
              <option value="all">全部风格</option>
              {templateCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.label}
                </option>
              ))}
            </SelectControl>
          </div>
        )}
        <TemplatePreviewRetry />
        <div
          className={`template-list${rows ? " template-rows" : ""}`}
          onKeyDown={navigateTemplates}
          data-preview-scroll
          ref={list}
        >
          {entries.map((template) => {
            const current = props.activeId === template.id;
            const isFav = favSet.has(template.id);
            const cat = effectiveTemplateCategory(template);
            const batch = () => props.onBatch(template);
            return (
              <div key={template.id} data-template-key={template.id} className="template-entry">
                <button
                  className={`template-card${current ? " active" : ""}`}
                  type="button"
                  aria-pressed={current}
                  title={`${current ? "重新套用" : "套用到当前照片"} · ${template.name}\n双击或 Shift + Enter 进入相框调整\n${template.description}`}
                  onContextMenu={(event) => {
                    if (props.selected) {
                      event.preventDefault();
                      batch();
                    }
                  }}
                  onClick={(event) => {
                    if (event.detail < 2) props.onApply(template);
                  }}
                  onDoubleClick={() => props.onAdjust()}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      event.stopPropagation();
                      if (!event.repeat) {
                        props.onApply(template);
                        props.onAdjust();
                      }
                    }
                  }}
                >
                  <TemplatePreview template={template} photo={props.photo} defer={entries.length > 12} />
                  <span className="template-card-copy">
                    <strong>{template.name}</strong>
                    {rows && (
                      <small>
                        {current && props.modified
                          ? "已调整"
                          : `${sourceDisplayName(template, sourceList)} · ${categoryLabel(cat)}`}
                      </small>
                    )}
                  </span>
                  {current && <Check weight="bold" aria-hidden />}
                </button>
                {props.onToggleFavorite && (
                  <button
                    className={`template-fav-action${isFav ? " is-favorited" : ""}`}
                    type="button"
                    aria-pressed={isFav}
                    aria-label={`${isFav ? "取消收藏" : "收藏"} ${template.name}`}
                    title={isFav ? "取消收藏" : "收藏模板"}
                    onClick={() => props.onToggleFavorite?.(template.id)}
                  >
                    <Star weight={isFav ? "fill" : "regular"} aria-hidden />
                  </button>
                )}
                {!!props.selected && (
                  <button
                    className="template-batch-action"
                    type="button"
                    aria-label={`将${template.name}套用到已勾选 ${props.selected} 张`}
                    title={`套用到已勾选 ${props.selected} 张`}
                    onClick={batch}
                  >
                    <Copy aria-hidden />
                  </button>
                )}
              </div>
            );
          })}
          {!entries.length && (
            <div className="template-browser-empty">
              <p className="field-hint">
                {filterActive
                  ? "没有匹配的模板。"
                  : source === "favorites"
                    ? "还没有收藏模板，点模板左上角星标即可收藏。"
                    : source.startsWith("source:")
                      ? "该外部模板源尚未同步或暂无模板，请在「模板库 → 模板源管理」中同步。"
                      : "还没有个人模板。调整好照片后，点「另存为模板」。"}
              </p>
              {filterActive && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => {
                    setQuery("");
                    setCategory("all");
                  }}
                >
                  清除筛选
                </button>
              )}
            </div>
          )}
        </div>
      </section>
    </TemplatePreviewScope>
  );
}
