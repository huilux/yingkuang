import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { X } from "@phosphor-icons/react";
import { tryoutNotice } from "./template-suggestions";
import { TemplatePreview } from "../TemplatePreview";
import type { PhotoAsset, TemplateRecord } from "../types";

type Comparison = { ids: string[]; index: number };

// Keep temporary renderings outside the actual canvas, including its view,
// selection, undo stack and any pending edits in the other inspector.
export function useTemplateTryout(
  list: RefObject<HTMLDivElement | null>,
  photo: PhotoAsset,
  templates: TemplateRecord[],
  onApply: (template: TemplateRecord) => void,
  blocked: boolean,
  historyRevision: number,
) {
  const timer = useRef<number | undefined>(undefined);
  const [hover, setHover] = useState<TemplateRecord>();
  const [comparison, setComparison] = useState<Comparison>();
  const comparing = !!comparison;
  const [a, b] = comparison?.ids.map(id => templates.find(item => item.id === id)) ?? [];
  const candidate = comparison ? (comparison.index ? b : a) : hover;
  const notice = candidate && tryoutNotice(candidate, photo);
  const target = candidate && list.current?.closest(".workbench")?.querySelector(".editor-panel");

  function leave() {
    clearTimeout(timer.current);
    timer.current = undefined;
    setHover(undefined);
  }
  function close() {
    leave();
    setComparison(undefined);
  }
  function enter(template: TemplateRecord) {
    leave();
    if (comparing || blocked) return;
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      setHover(template);
    }, 300);
  }
  function pick(template: TemplateRecord) {
    leave();
    if (!comparison) return onApply(template);
    const ids = [...comparison.ids];
    let index = ids.indexOf(template.id);
    if (index < 0) {
      index = ids.length < 2 ? ids.length : comparison.index;
      ids[index] = template.id;
    }
    setComparison({ ids, index });
  }

  useLayoutEffect(() => {
    close();
    return () => clearTimeout(timer.current);
  }, [photo.id, blocked, historyRevision]);
  useEffect(() => {
    const outside = (event: Event) => {
      if (!(event.target instanceof Element) || !list.current?.parentElement?.contains(event.target)) close();
    };
    const key = (event: KeyboardEvent) => {
      if (event.isComposing || event.key !== "Escape" || event.defaultPrevented) return;
      if (!hover && !comparing && timer.current === undefined) return;
      // Let search, open menus and other local controls consume Escape first.
      if (event.target instanceof Element && event.target.closest(
        'input, textarea, [contenteditable=true], [role=combobox][aria-expanded=true], details[open], [role=dialog]',
      )) {
        leave();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    window.addEventListener("blur", close);
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("focusin", outside, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("blur", close);
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("focusin", outside, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [hover, comparing, list]);

  return {
    comparing, enter, leave, pick, close,
    slot: (id: string) => id === a?.id ? "A" : id === b?.id ? "B" : undefined,
    toggle: () => {
      close();
      if (!comparison) setComparison({ ids: [], index: 0 });
    },
    panel: comparison && (
      <div className="comparison-controls">
        <div>
          {[a, b].map((item, index) => (
            <button type="button" key={index} disabled={!item} aria-pressed={!!item && comparison.index === index}
              title={item?.name} onClick={() => item && pick(item)}>
              <b>{index ? "B" : "A"}</b><span>{item?.name ?? "待选择"}</span>
            </button>
          ))}
        </div>
        <div>
          <span>{!a ? "点选两款模板" : !b ? "再选一款模板" : "点选新模板可替换当前项"}</span>
          <button type="button" className="compare-apply" disabled={!candidate}
            onClick={() => { if (candidate) onApply(candidate); close(); }}>套用</button>
          <button type="button" aria-label="退出模板对比" onClick={close}><X /></button>
        </div>
      </div>
    ),
    overlay: target && candidate && !blocked && createPortal(
      <div className="template-tryout">
        <TemplatePreview key={candidate.id} template={candidate} photo={photo} maxSize={1600} />
        <div role="status">
          <b>{comparison ? (comparison.index ? "B" : "A") : "试用"}</b>
          <strong>{candidate.name}</strong>
          {notice && <span className="tryout-notice" title={notice}>{notice}</span>}
          <span>{comparison ? "Esc 退出对比" : "单击套用"}</span>
        </div>
      </div>, target,
    ),
  };
}
