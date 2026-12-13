import { useEffect, useRef } from "react";
import { ArrowClockwise, CaretDown, FolderOpen, Plus } from "@phosphor-icons/react";

export function HeaderImport({
  busy,
  onImport,
  onReview,
}: {
  busy: boolean;
  onImport: (mode: "folder" | "files") => void;
  onReview?: () => void;
}) {
  const root = useRef<HTMLDetailsElement>(null);
  function close() {
    const menu = root.current;
    if (!menu) return;
    menu.open = false;
    menu.querySelector("summary")?.focus({ preventScroll: true });
  }
  useEffect(() => {
    const dismiss = (event: Event) => {
      const menu = root.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, []);
  return (
    <div className="library-import-actions">
      <button
        className="tool-button"
        type="button"
        onClick={() => onImport("files")}
        disabled={busy}
        title="添加照片 (Ctrl/⌘+I)"
      >
        <Plus weight="bold" />
        添加照片
      </button>
      <details
        className="photo-action-menu"
        data-photo-menu
        ref={root}
        onKeyDown={(event) => {
          if (busy || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            close();
          } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            event.stopPropagation();
            const menu = event.currentTarget;
            menu.open = true;
            const items = [...menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
            const index = items.indexOf(event.target as HTMLButtonElement);
            const next = event.key === "ArrowDown" ? index + 1 : index < 0 ? items.length - 1 : index - 1;
            items[(next + items.length) % items.length]?.focus();
          }
        }}
      >
        <summary
          aria-label="更多照片导入方式"
          title="更多照片导入方式"
          aria-disabled={busy}
          tabIndex={busy ? -1 : 0}
          onClick={(event) => {
            if (busy) event.preventDefault();
          }}
        >
          <CaretDown aria-hidden />
        </summary>
        <div className="photo-action-options">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              close();
              onImport("folder");
            }}
          >
            <FolderOpen />
            导入文件夹
          </button>
          {onReview && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                close();
                onReview();
              }}
            >
              <ArrowClockwise />
              核对当前原片
            </button>
          )}
        </div>
      </details>
    </div>
  );
}
