import { reveal, stopReveal, useSelectionMotion } from "./navigation-motion";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { Command, MagnifyingGlass } from "@phosphor-icons/react";
import { Modal } from "../Modal";
import { findCommands, type Actions, type CommandId } from "./commands";
import type { Keymap } from "../ui-preferences";

export function CommandTrigger({ mode, open }: { mode: Keymap; open: () => void }) {
  return (
    <button
      type="button"
      className="command-trigger"
      aria-label="查找命令"
      onClick={open}
      title={mode === "vim" ? "Vim · 按 : 输入命令" : "查找命令 (Ctrl/⌘ + K)"}
    >
      <Command aria-hidden />
      {mode === "vim" && <span>Vim</span>}
    </button>
  );
}

export function CommandPalette({
  actions,
  mode,
  onClose,
  onExecute,
}: {
  actions: Actions;
  mode: Keymap;
  onClose: () => void;
  onExecute: (id: CommandId) => void;
}) {
  const id = useId();
  const [query, setQuery] = useState(""),
    [index, setIndex] = useState(0);
  const entries = findCommands(actions, query);
  const current = Math.min(index, entries.length - 1);
  const list = useRef<HTMLDivElement>(null);
  const previous = useRef("");
  useLayoutEffect(() => {
    const box = list.current;
    const target = box?.querySelector<HTMLElement>("[aria-selected=true]");
    if (!box || !target) return;
    const min = target.offsetTop - 6;
    const max = min + target.offsetHeight + 12 - box.clientHeight;
    reveal(
      box,
      "scrollTop",
      Math.max(0, Math.min(min, Math.max(box.scrollTop, max))),
      query === previous.current,
    );
    previous.current = query;
    return () => stopReveal(box);
  }, [query, current]);
  useSelectionMotion(list, entries[current]?.[0], ".command-cursor");
  return (
    <Modal onClose={onClose} className="modal-backdrop command-backdrop">
      <section className="command-palette" role="dialog" aria-modal="true" aria-label="查找命令">
        <div className="command-input">
          {mode === "vim" ? <strong aria-hidden>:</strong> : <MagnifyingGlass aria-hidden />}
          <input
            role="combobox"
            aria-label="查找命令"
            aria-controls={id}
            aria-expanded="true"
            aria-autocomplete="list"
            aria-activedescendant={current < 0 ? undefined : `${id}-${current}`}
            autoComplete="off"
            data-modal-initial
            placeholder={mode === "vim" ? "输入命令，如 w、export、set" : "查找命令或输入操作名称"}
            value={query}
            onChange={(e) => {
              setIndex(0);
              setQuery(e.currentTarget.value);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              const key = e.ctrlKey
                ? ({ n: "ArrowDown", p: "ArrowUp" } as Record<string, string>)[e.key]
                : e.key;
              if (!entries.length) return;
              if (key === "Enter") {
                e.preventDefault();
                if (!e.repeat) onExecute(entries[current][0]);
              }
              if ((key === "Home" || key === "End" || key === "PageDown" || key === "PageUp") && !query) {
                e.preventDefault();
                const height = list.current?.querySelector("button")?.offsetHeight || 35;
                const page = Math.max(1, Math.floor((list.current?.clientHeight ?? 0) / height) - 1);
                setIndex(
                  key === "Home"
                    ? 0
                    : key === "End"
                      ? entries.length - 1
                      : Math.min(
                          entries.length - 1,
                          Math.max(0, current + (key === "PageDown" ? page : -page)),
                        ),
                );
              }
              if (key === "ArrowDown" || key === "ArrowUp") {
                e.preventDefault();
                setIndex((current + (key === "ArrowDown" ? 1 : -1) + entries.length) % entries.length);
              }
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <div className="command-list" ref={list} id={id} role="listbox" aria-label="可用命令">
          {entries.map(([key, label, , classic, vim], i) => {
            const shortcut = mode === "vim" ? vim || classic : classic;
            return (
              <button
                type="button"
                key={key}
                role="option"
                aria-selected={current === i}
                id={`${id}-${i}`}
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onExecute(key)}
              >
                {current === i && <i className="command-cursor" aria-hidden />}
                <span>{label}</span>
                {shortcut && <kbd>{shortcut}</kbd>}
              </button>
            );
          })}
          {!entries.length && <p role="status">没有匹配的命令</p>}
        </div>
        <footer>
          <span>↑ ↓ 选择　↵ 执行</span>
          <span>
            {mode === "vim" ? "Vim" : "标准快捷键"} · {entries.length} 项
          </span>
        </footer>
      </section>
    </Modal>
  );
}
