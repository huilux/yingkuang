import { useLayoutEffect, useRef, type RefObject } from "react";
import { actionFor, directions, type Actions, type ActionId } from "./commands";
import type { Keymap } from "../ui-preferences";

type Options = {
  actions: Actions;
  mode: Keymap;
  blocked: () => boolean;
  moveSelection?: (dx: number, dy: number) => void;
};
const editable =
  "input:not([type=range],[type=checkbox]), textarea, select, [role=combobox], [contenteditable=true]";

// Dispatch only from the topmost workspace. The grid, menus, sliders and
// filmstrip get first refusal, and text editing stays native in either map.
export function useWorkspaceShortcuts(shell: RefObject<HTMLElement | null>, options: Options) {
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });
  useLayoutEffect(() => {
    let firstG = -Infinity;
    const reset = () => {
      firstG = -Infinity;
    };
    function onKey(event: KeyboardEvent) {
      const { actions, mode, blocked, moveSelection } = latest.current;
      const root = shell.current;
      if (
        !root ||
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.altKey ||
        blocked()
      )
        return reset();
      const target = event.target instanceof Element ? event.target : document.body;
      if (target === document.body || target === document.documentElement) {
        const roots = document.querySelectorAll(".app-shell:not([inert])");
        if (roots[roots.length - 1] !== root) return reset();
      } else if (target.closest(".app-shell") !== root) return reset();
      if (target.closest('[inert], [role="dialog"], [role="alertdialog"], [role="listbox"]')) return reset();
      const key = event.key.toLowerCase(),
        cmd = event.ctrlKey || event.metaKey;
      const field = target.closest(editable);
      let action: ActionId | undefined = actionFor(event, mode);
      if (field && !(cmd && (key === "s" || key === "o"))) {
        reset();
        if (
          mode === "vim" &&
          event.key === "Escape" &&
          !target.closest("[aria-expanded=true],.parameter-picker,.photo-filters")
        )
          action = "returnToCanvas";
        else return;
      }
      if (!cmd && target.closest("details[open][data-photo-menu], .template-menu[open], .layer-add-menu"))
        return reset();
      const isVimG = mode === "vim" && !field && !cmd && !event.shiftKey && key === "g";
      if (isVimG) {
        event.preventDefault();
        if (event.repeat) return;
        const now = performance.now();
        if (now - firstG > 700) {
          firstG = now;
          return;
        }
        action = "first";
      }
      reset();
      const plainSurface = target === document.body || target === root || target.closest(".design-canvas");
      if (!field && !cmd && !event.shiftKey && plainSurface) {
        if (key === "home") action = "first";
        if (key === "end") action = "last";
      }
      if (mode === "vim" && !field && !cmd && directions[key]) {
        if (moveSelection && (plainSurface || target.closest(".watermark-inspector,.watermark-layers"))) {
          event.preventDefault();
          const amount = event.shiftKey ? 10 : 1;
          moveSelection(
            key === "h" ? -amount : key === "l" ? amount : 0,
            key === "k" ? -amount : key === "j" ? amount : 0,
          );
          return;
        }
        action = key === "j" || key === "l" ? "next" : "previous";
      }
      if (
        mode === "vim" &&
        !cmd &&
        key === "escape" &&
        action === "exitFocus" &&
        !actions.exitFocus &&
        !plainSurface
      )
        action = "returnToCanvas";
      const run = action && actions[action];
      if (!run) return;
      event.preventDefault();
      if (
        event.repeat &&
        action !== "previous" &&
        action !== "next" &&
        action !== "undo" &&
        action !== "redo"
      )
        return;
      if ((field || action === "returnToCanvas") && target instanceof HTMLElement) target.blur();
      run();
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", reset);
    document.addEventListener("focusin", reset);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", reset);
      document.removeEventListener("focusin", reset);
    };
  }, [shell]);
}
