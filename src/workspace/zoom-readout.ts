import { useSyncExternalStore } from "react";

// The camera publishes at most once per animation frame. React can defer a
// normal state update under load, leaving the old percentage in the input if
// the user immediately grabs the slider. Only the readout subscribes here.
export function createZoomReadout() {
  let value = 100;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(percent: number) {
      if (percent === value) return;
      value = percent;
      for (const notify of listeners) notify();
    },
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
  };
}

export type ZoomReadout = ReturnType<typeof createZoomReadout>;

export function useZoomPercent(readout: ZoomReadout) {
  return useSyncExternalStore(readout.subscribe, readout.get);
}
