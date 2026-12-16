import { useLayoutEffect, useRef, useState } from "react";
import type { EditHistory, HistoryEntry } from "../edit-history";
import type { PhotoAsset } from "../types";
import { Modal } from "../Modal";

export function HistoryDialog({ history, photos, onChoose, onClose }: {
  history: EditHistory<HistoryEntry>;
  photos: ReadonlyMap<string, PhotoAsset>;
  onChoose: (index: number) => void;
  onClose: () => void;
}) {
  const current = history.position;
  const [selected, setSelected] = useState(current);
  const list = useRef<HTMLDivElement>(null);
  const entries = [undefined, ...history.timeline];
  useLayoutEffect(() => {
    const row = list.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  return (
    <Modal onClose={onClose}>
      <section className="compact-dialog history-dialog" aria-labelledby="history-title" role="dialog" aria-modal="true">
        <div className="compact-dialog-header">
          <div>
            <h2 id="history-title">编辑历史</h2>
            <span>本次工作区 · {entries.length - 1} 步 · 包含所有照片</span>
          </div>
        </div>
        <div className="history-list" ref={list} onKeyDown={event => {
          const next = { ArrowUp: selected - 1, ArrowDown: selected + 1, Home: 0, End: entries.length - 1 }[event.key];
          if (next === undefined) return;
          event.preventDefault();
          setSelected(Math.max(0, Math.min(entries.length - 1, next)));
        }}>
          {entries.map((entry, index) => {
            const ids = entry ? Object.keys(entry.documents) : [];
            const target = ids.length === 1 ? photos.get(ids[0])?.fileName : ids.length ? ids.length + " 张照片" : "";
            const label = entry?.label ?? (index === 0 ? "最早保留的状态" : "编辑排版");
            return (
              <button type="button" key={index} tabIndex={index === selected ? 0 : -1}
                data-modal-initial={index === current ? "" : undefined}
                aria-current={index === current ? "step" : undefined}
                aria-pressed={index === selected} onClick={() => setSelected(index)}>
                <span>{index}</span>
                <strong title={label}>{label}</strong>
                <small title={target}>{target}</small>
                <span>{index === current ? "当前" : index > current ? "可重做" : ""}</span>
              </button>
            );
          })}
        </div>
        <footer>
          <span>回退后可重做，继续编辑会清除后续步骤。</span>
          <button type="button" className="button secondary" onClick={onClose}>取消</button>
          <button type="button" className="button primary" disabled={selected === current}
            onClick={() => onChoose(selected)}>恢复到此步</button>
        </footer>
      </section>
    </Modal>
  );
}
