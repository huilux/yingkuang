import { suggestedTemplates } from "./template-suggestions";
import { worksWithoutExif } from "./missing-metadata";
import { useTemplateTryout } from "./useTemplateTryout";
import { useTemplateMotion } from "./panel-motion";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import {
  Books,
  CaretDown,
  Check,
  Copy,
  DotsThree,
  FloppyDisk,
  GridFour,
  MagnifyingGlass,
  Rows,
  Stack,
  Star,
  X,
} from "@phosphor-icons/react";
import { SelectControl } from "../SelectControl";
import { TemplatePreview, templatePreviewRatio, TemplatePreviewRetry, TemplatePreviewScope } from "../TemplatePreview";
import {
  categoryLabel,
  effectiveTemplateCategory,
  filterAndSortTemplates,
  templateCategories,
} from "../template-organization";
import { sourceDisplayName, type SourceState } from "../template-sources";
import type { PhotoAsset, TemplateCategory, TemplateRecord } from "../types";

export type TemplateView = {
  source: "all" | "suggested" | "favorites" | "recent" | "noExif" | "builtin" | "personal" | `source:${string}`;
  rows: boolean;
};
type TemplateProps = {
  view: TemplateView;
  blocked: boolean;
  historyRevision: number;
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
            active?.sourceId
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
  // A very wide and a very tall frame can occupy separate rows even in grid mode.
  const sameRow = (a: number, b: number) =>
    cards[a] && cards[b] && cards[a].getBoundingClientRect().top === cards[b].getBoundingClientRect().top;
  const secondColumn = sameRow(index, index - 1);
  const up = secondColumn || sameRow(index - 1, index - 2) ? -2 : -1;
  const down = sameRow(index, index + 1) || (secondColumn && sameRow(index + 1, index + 2)) ? 2 : 1;
  const vim = event.currentTarget.closest('[data-keymap="vim"]');
  const delta: Record<string, number> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: up,
    ArrowDown: down,
    Home: -index,
    End: cards.length - 1 - index,
  };
  if (vim) Object.assign(delta, { h: -1, j: down, k: up, l: 1 });
  if (delta[event.key] === undefined) return;
  event.preventDefault();
  event.stopPropagation();
  cards[Math.max(0, Math.min(cards.length - 1, index + delta[event.key]))].focus();
}

// Shipped names use a subtitle for the variant. Keep user-defined names intact.
function TemplateGridLabel({ template }: { template: TemplateRecord }) {
  const parts = template.builtIn
    ? template.name.match(/^(.+?)( · )(.+)$/) ?? template.name.match(/^(.+-.+)(-)(.+)$/)
    : null;
  return (
    <>
      <strong>{parts?.[1] ?? template.name}</strong>
      {parts && <span className="visually-hidden">{parts[2]}</span>}
      <small>{parts?.[3] ?? categoryLabel(effectiveTemplateCategory(template))}</small>
    </>
  );
}

// Width proportional to the finished frame ratio gives each pair equal height.
// Keep cards as keyed siblings so moving a favorite across rows preserves focus.
function templateGridItems(entries: TemplateRecord[], photo: PhotoAsset) {
  const ratios = entries.map((template) => templatePreviewRatio(template, photo));
  return entries.map((template, index) => {
    const aspectRatio = ratios[index];
    const neighbor = ratios[index % 2 === 0 ? index + 1 : index - 1] ?? aspectRatio;
    // Give each frame at least a third of the row for the title and both actions.
    const separate = Math.max(aspectRatio, neighbor) > 2 * Math.min(aspectRatio, neighbor);
    const share = separate ? 1 : aspectRatio / (aspectRatio + neighbor);
    return { template, aspectRatio, share };
  });
}

const emptySources: readonly SourceState[] = [];

export function TemplateBrowser(props: TemplateProps) {
  const { source: rawSource, rows } = props.view;
  const list = useRef<HTMLDivElement>(null);
  const trial = useTemplateTryout(list, props.photo, props.templates, props.onApply, props.blocked, props.historyRevision);
  const searchInput = useRef<HTMLInputElement>(null);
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
  const scope = source === "builtin" ? "official" : source === "noExif" || source === "suggested" ? "all" : source;
  const pool = useMemo(() => source === "noExif"
    ? props.templates.filter(item => worksWithoutExif(item, props.photo)) : props.templates,
    [source, props.templates, props.photo]);
  const filtered = useMemo(
    () =>
      filterAndSortTemplates(pool, {
        scope,
        category,
        query,
        favorites: props.favorites,
        recent: props.recent,
        prioritizeFavorites: source === "all",
        sourceNames,
      }),
    [pool, scope, category, query, props.favorites, props.recent, source, sourceNames],
  );

  const entries = useMemo(() => source === "suggested"
    ? suggestedTemplates(filtered, props.photo) : filtered, [filtered, source, props.photo]);
  const gridItems = useMemo(() => templateGridItems(entries, props.photo), [entries, props.photo]);

  useLayoutEffect(() => {
    const node = list.current?.querySelector<HTMLElement>(".active");
    if (!node || !list.current) return;
    const bounds = list.current.getBoundingClientRect();
    const card = node.getBoundingClientRect();
    if (card.top < bounds.top || card.bottom > bounds.bottom)
      list.current.scrollTop += card.top - bounds.top - (bounds.height - card.height) / 2;
  }, [props.activeId, source, rows]);

  const filterActive = query.trim().length > 0 || category !== "all";
  const prepare = useTemplateMotion(list, rows, `${source}:${category}:${query}`);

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
            <option value="recent">最近使用</option>
            <option value="suggested">适合此照片</option>
            <option value="noExif">无参数模板</option>
            <option value="builtin">官方模板</option>
            <option value="personal">我的模板</option>
            {sourceList
              .filter((item) => item.config.enabled)
              .map((item) => (
                <option key={item.config.id} value={`source:${item.config.id}`}>
                  {`源：${item.config.name}`}
                </option>
              ))}
          </SelectControl>
          <span className="template-count" role="status">
            {entries.length}
            <span className="visually-hidden"> 个模板</span>
          </span>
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
            <Books aria-hidden />
            <span className="visually-hidden">管理模板库</span>
          </button>
          <TemplateMenu {...props} />
        </div>
        <div className="template-shortcuts">
          {(["recent", "favorites"] as const).map(key => (
            <button type="button" key={key} aria-pressed={source === key}
              onClick={() => { prepare(); props.onView({ source: source === key ? "all" : key, rows }); }}>
              {key === "recent" ? "最近" : "收藏"}
            </button>
          ))}
          <button type="button" aria-pressed={source === "suggested"} title="根据当前照片的裁切、拍摄参数和个人署名推荐"
            onClick={() => { prepare(); props.onView({ source: source === "suggested" ? "all" : "suggested", rows }); }}>推荐</button>
          <button type="button" aria-pressed={trial.comparing} onClick={trial.toggle}>对比</button>
        </div>
        {source === "suggested" && !trial.comparing &&
          <p className="template-suggestion-note">优先匹配裁切比例，隐藏缺参数或署名的样式。</p>}
        {trial.panel}
        {trial.overlay}
        <div className="template-browser-filter">
          <div className="template-browser-search">
            <MagnifyingGlass aria-hidden />
            <input
              ref={searchInput}
              type="search"
              aria-label="筛选模板"
              placeholder="搜索名称或标签"
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.stopPropagation();
                  if (query) setQuery("");
                  else event.currentTarget.blur();
                }
              }}
            />
            {query && (
              <button
                type="button"
                aria-label="清空模板搜索"
                onClick={() => {
                  setQuery("");
                  searchInput.current?.focus();
                }}
              >
                <X />
              </button>
            )}
          </div>
          <SelectControl
            className={category !== "all" ? "is-filtered" : ""}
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
        <TemplatePreviewRetry />
        <div
          className={`template-list${rows ? " template-rows" : ""}`}
          onKeyDown={navigateTemplates}
          onScroll={trial.leave}
          data-preview-scroll
          ref={list}
        >
          {gridItems.map(({ template, aspectRatio, share }) => {
            const current = props.activeId === template.id;
            const isFav = favSet.has(template.id);
            const batch = () => { trial.close(); props.onBatch(template); };
            const slot = trial.slot(template.id);
            return (
              <div
                key={template.id}
                data-template-key={template.id}
                className="template-entry"
                style={{ "--template-share": share } as CSSProperties}
              >
                <button
                  className={`template-card${current ? " active" : ""}`}
                  type="button"
                  aria-pressed={trial.comparing ? !!slot : current}
                  onPointerEnter={event => { if (event.pointerType === "mouse") trial.enter(template); }}
                  onPointerLeave={trial.leave}
                  onPointerCancel={trial.leave}
                  title={trial.comparing ? `对比 · ${template.name}` : `${current ? "重新套用" : "套用到当前照片"} · ${template.name}\n双击或 Shift + Enter 进入相框调整\n${template.description}`}
                  onContextMenu={(event) => {
                    if (props.selected && !trial.comparing) {
                      event.preventDefault();
                      batch();
                    }
                  }}
                  onClick={(event) => {
                    if (event.detail < 2) trial.pick(template);
                  }}
                  onDoubleClick={() => { if (!trial.comparing) props.onAdjust(); }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      event.stopPropagation();
                      if (!event.repeat) {
                        trial.pick(template);
                        if (!trial.comparing) props.onAdjust();
                      }
                    }
                  }}
                >
                  <TemplatePreview template={template} photo={props.photo} maxSize={window.devicePixelRatio > 1 ? 560 : 360}
                    aspectRatio={aspectRatio} defer={entries.length > 12} />
                  {slot && <span className="template-slot">{slot}</span>}
                  <span className="template-card-copy">
                    {rows ? (
                      <>
                        <strong>{template.name}</strong>
                        <small>
                          {current && props.modified
                            ? "已调整"
                            : `${sourceDisplayName(template, sourceList)} · ${categoryLabel(effectiveTemplateCategory(template))}`}
                        </small>
                      </>
                    ) : (
                      <TemplateGridLabel template={template} />
                    )}
                    {current && <Check className="template-check" weight="bold" aria-hidden />}
                  </span>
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
                {!!props.selected && !trial.comparing && (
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
                  : source === "recent" ? "套用过的模板会显示在这里。"
                  : source === "suggested" ? "没有匹配当前照片的模板，可切回全部或补充参数。"
                  : source === "noExif" ? "没有适合当前画幅的无参数模板。"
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
