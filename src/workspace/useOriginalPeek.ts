import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { EditorCanvasHandle } from "../EditorCanvas";

// A hold is deliberately transient. Releasing it cannot change the selected
// photo, camera, document, active layer or undo history.
export function useOriginalPeek(
  enabled: boolean,
  photoId: string | undefined,
  canvas: RefObject<EditorCanvasHandle | null>,
) {
  const [visible, setVisible] = useState(false);
  const owner = useRef<HTMLButtonElement>(null);
  const source = useRef<"pointer" | "key" | null>(null);
  function start(input: "pointer" | "key") {
    if (source.current || !enabled || canvas.current?.isInteracting()) return;
    source.current = input;
    setVisible(true);
  }
  function end() {
    source.current = null;
    setVisible(false);
  }
  useLayoutEffect(() => {
    end();
    if (!enabled) return;
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if (source.current) {
        if (event.key === "Escape") end();
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (
        event.key !== "\\" ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey ||
        event.repeat
      )
        return;
      const target = event.target instanceof Element ? event.target : document.body;
      const shell = owner.current?.closest(".app-shell");
      if (!shell || owner.current?.closest("[inert]")) return;
      if (target === document.body || target === document.documentElement) {
        const roots = document.querySelectorAll(".app-shell:not([inert])");
        if (roots[roots.length - 1] !== shell) return;
      } else if (!shell.contains(target)) return;
      if (
        target.closest(
          'input,textarea,select,[contenteditable=true],[role="combobox"],[role="dialog"],[role="menu"],details[open][data-photo-menu],.layer-add-menu',
        )
      )
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
      start("key");
    }
    function keyup(event: KeyboardEvent) {
      if (
        source.current === "key" &&
        (event.key === "\\" || event.code === "Backslash" || event.key === " " || event.key === "Enter")
      )
        end();
    }
    function visibility() {
      if (document.hidden) end();
    }
    window.addEventListener("keydown", keydown, true);
    window.addEventListener("keyup", keyup, true);
    window.addEventListener("blur", end);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("keydown", keydown, true);
      window.removeEventListener("keyup", keyup, true);
      window.removeEventListener("blur", end);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [enabled, photoId, canvas]);
  return { owner, visible: visible && enabled, start, end };
}
