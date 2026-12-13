import { useEffect, useLayoutEffect, useRef } from "react";
import { ClipboardText, Copy, Eye, PencilSimple } from "@phosphor-icons/react";
import { Modal } from "../Modal";
import type { PhotoAsset, EditorDocument } from "../types";

export type CopiedLayout = { sourceId: string; fileName: string; design: EditorDocument; templateId: string };
export type MenuPoint = { id: string; x: number; y: number; trigger: HTMLElement | null };

// Keyboard invocation is anchored to the focused photo. The grid keeps
// focus on its viewport, with aria-current identifying the selected cell.
export function photoMenuPoint(
  target: Element,
  activeId: string,
  x?: number,
  y?: number,
): MenuPoint | undefined {
  const grid = target.closest(".grid-viewport");
  const origin =
    target.closest<HTMLElement>("[data-photo-context]") ??
    (x === undefined && grid ? grid.querySelector<HTMLElement>(".grid-cell[aria-current=true]") : null) ??
    target.closest<HTMLElement>(".design-canvas,.current-photo-menu");
  if (!origin) return;
  const bounds = origin.getBoundingClientRect();
  return {
    id: origin.dataset.photoContext ?? activeId,
    x: x ?? bounds.left + Math.min(36, bounds.width / 2),
    y: y ?? bounds.top + Math.min(36, bounds.height + 5),
    trigger:
      origin.closest<HTMLElement>(".grid-viewport") ??
      origin.querySelector<HTMLElement>(".photo-open-button") ??
      origin,
  };
}

type Props = {
  point: MenuPoint;
  photo: PhotoAsset;
  checked: boolean;
  copied?: CopiedLayout;
  onClose: () => void;
  onEdit: () => void;
  onPreview: () => void;
  onCheck: () => void;
  onCopy: () => void;
  onPaste: () => void;
};
export function PhotoMenu({
  point,
  photo,
  checked,
  copied,
  onClose,
  onEdit,
  onPreview,
  onCheck,
  onCopy,
  onPaste,
}: Props) {
  const modifier = /Mac/i.test(navigator.platform) ? "⌘" : "Ctrl";
  const menu = useRef<HTMLDivElement>(null);
  const latest = useRef(onClose);
  latest.current = onClose;
  function dismiss() {
    if (point.trigger?.isConnected) point.trigger.focus({ preventScroll: true });
    onClose();
  }
  useLayoutEffect(() => {
    const node = menu.current!;
    node.style.left = Math.max(8, Math.min(innerWidth - node.offsetWidth - 8, point.x)) + "px";
    node.style.top = Math.max(8, Math.min(innerHeight - node.offsetHeight - 8, point.y)) + "px";
    node.querySelector("button")?.focus({ preventScroll: true });
  }, [point]);
  useEffect(() => {
    const close = () => latest.current();
    const outside = (event: Event) => {
      if (event.target instanceof Element && event.target.closest(".current-photo-menu")) return;
      if (!menu.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("wheel", outside, true);
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("wheel", outside, true);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
    };
  }, []);
  function invoke(run: () => void) {
    dismiss();
    run();
  }
  return (
    <div
      className="layout-menu"
      role="menu"
      aria-label="照片操作"
      ref={menu}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        if (event.key === "Escape" || event.key === "Tab") {
          event.preventDefault();
          dismiss();
          return;
        }
        if (
          (event.ctrlKey || event.metaKey) &&
          event.shiftKey &&
          !event.altKey &&
          ["c", "v"].includes(event.key.toLowerCase())
        ) {
          event.preventDefault();
          if (event.repeat) return;
          if (event.key.toLowerCase() === "c") invoke(onCopy);
          else if (copied) invoke(onPaste);
          return;
        }
        const nodes = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
        const current = nodes.indexOf(event.target as HTMLButtonElement);
        const vim = event.currentTarget.closest('[data-keymap="vim"]');
        const next =
          event.key === "ArrowDown" || (vim && event.key === "j")
            ? current + 1
            : event.key === "ArrowUp" || (vim && event.key === "k")
              ? current - 1
              : event.key === "Home"
                ? 0
                : event.key === "End"
                  ? nodes.length - 1
                  : undefined;
        if (next !== undefined) {
          event.preventDefault();
          nodes[(next + nodes.length) % nodes.length]?.focus();
        }
      }}
    >
      <strong title={photo.fileName}>{photo.fileName}</strong>
      <button type="button" role="menuitem" onClick={() => invoke(onEdit)}>
        <PencilSimple />
        编辑这张
      </button>
      <button type="button" role="menuitem" onClick={() => invoke(onPreview)}>
        <Eye />
        预览成品
      </button>
      <button type="button" role="menuitemcheckbox" aria-checked={checked} onClick={() => invoke(onCheck)}>
        <span className="check-control" aria-hidden />
        {checked ? "取消勾选" : "勾选照片"}
      </button>
      <hr />
      <button type="button" role="menuitem" aria-label="复制排版" onClick={() => invoke(onCopy)}>
        <Copy />
        复制排版<kbd aria-hidden>{modifier} ⇧ C</kbd>
      </button>
      <button
        type="button"
        role="menuitem"
        aria-label="粘贴排版"
        disabled={!copied}
        onClick={() => invoke(onPaste)}
      >
        <ClipboardText />
        粘贴排版<kbd aria-hidden>{modifier} ⇧ V</kbd>
      </button>
      {copied && <small title={copied.fileName}>排版来源 · {copied.fileName}</small>}
    </div>
  );
}

export function ConfirmLayoutPaste({
  fileName,
  onCancel,
  onConfirm,
}: {
  fileName: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal onClose={onCancel}>
      <section
        className="compact-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="paste-confirm-title"
        aria-describedby="paste-confirm-description"
      >
        <div className="compact-dialog-header">
          <h2 id="paste-confirm-title">替换含锁定水印的排版？</h2>
        </div>
        <div className="compact-dialog-body">
          <p id="paste-confirm-description">
            {fileName} 含锁定图层。粘贴会替换整套相框与水印，保留这张照片的裁切与拍摄参数。可一次撤销。
          </p>
        </div>
        <footer>
          <button type="button" data-modal-initial className="button secondary" onClick={onCancel}>
            取消
          </button>
          <button type="button" className="button primary" onClick={onConfirm}>
            替换排版
          </button>
        </footer>
      </section>
    </Modal>
  );
}
