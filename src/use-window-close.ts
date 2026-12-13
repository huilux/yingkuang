import { useEffect, useRef } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen, TauriEvent } from "@tauri-apps/api/event";

/** Native close gestures and the title-bar button use the same application guard. */
export function useWindowClose(enabled: boolean, request: () => Promise<void>, onError: (message: string) => void) {
  const current = useRef({ request, onError });
  current.current = { request, onError };
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    // A close-request listener keeps the native main window open. Only the
    // application guard may call destroy after saving or explicit dismissal.
    void listen(TauriEvent.WINDOW_CLOSE_REQUESTED, () => {
      if (!disposed) void current.current.request();
    }, { target: { kind: "Window", label: "main" } }).then(stop => { if (disposed) stop(); else unlisten = stop; })
      .catch(error => { if (!disposed) current.current.onError(`窗口关闭保护未能启用：${String(error)}`); });
    return () => { disposed = true; unlisten?.(); };
  }, [enabled]);
}

export const closeProtectedWindow = () => getCurrentWindow().destroy();
