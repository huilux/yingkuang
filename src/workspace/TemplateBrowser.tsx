import { useTemplateMotion } from "./panel-motion";
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from "react";
import {
  CaretDown,
  Check,
  Copy,
  DotsThree,
  FloppyDisk,
  Rows,
  Stack,
  SquaresFour,
  GridFour,
} from "@phosphor-icons/react";
import { SelectControl } from "../SelectControl";
import { TemplatePreview, TemplatePreviewRetry, TemplatePreviewScope } from "../TemplatePreview";
import type { PhotoAsset, TemplateRecord } from "../types";

export type TemplateView = { source: "all" | "builtin" | "personal"; rows: boolean };
type TemplateProps = {
  view: TemplateView;
  onView: (view: TemplateView) => void;
  onAdjust: () => void;

  templates: TemplateRecord[];
  activeId: string;
  defaultId: string;
  photo: PhotoAsset;
  selected: number;
  modified: boolean;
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
          disabled={!active}
          onClick={() => {
            hide(true);
            props.onUpdate();
          }}
          title="只更新当前方向，不改动其他照片"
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

export function TemplateBrowser(props: TemplateProps) {
  const { source, rows } = props.view;
  const list = useRef<HTMLDivElement>(null);
  const entries = props.templates.filter(
    (template) => source === "all" || (source === "builtin") === !!template.builtIn,
  );
  useLayoutEffect(() => {
    const node = list.current?.querySelector<HTMLElement>(".active");
    if (!node || !list.current) return;
    const bounds = list.current.getBoundingClientRect();
    const card = node.getBoundingClientRect();
    if (card.top < bounds.top || card.bottom > bounds.bottom)
      list.current.scrollTop += card.top - bounds.top - (bounds.height - card.height) / 2;
  }, [props.activeId, source, rows]);
  const prepare = useTemplateMotion(list, rows, source);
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
            <option value="builtin">官方模板</option>
            <option value="personal">我的模板</option>
          </SelectControl>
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
        <TemplatePreviewRetry />
        <div
          className={`template-list${rows ? " template-rows" : ""}`}
          onKeyDown={navigateTemplates}
          data-preview-scroll
          ref={list}
        >
          {entries.map((template) => {
            const current = props.activeId === template.id;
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
                        {current && props.modified ? "已调整" : template.builtIn ? "官方模板" : "我的模板"}
                      </small>
                    )}
                  </span>
                  {current && <Check weight="bold" aria-hidden />}
                </button>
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
          {!entries.length && <p className="field-hint">还没有个人模板。调整好照片后，点「另存为模板」。</p>}
        </div>
      </section>
    </TemplatePreviewScope>
  );
}
