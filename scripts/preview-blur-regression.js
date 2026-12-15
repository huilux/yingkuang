// Exercise the async failure path without changing the editor's live worker.
(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { paintBlur } = await import("/src/preview-blur.ts?worker-test=" + Date.now());
  const original = window.Worker;
  const controller = new AbortController();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  const target = canvas.cloneNode();
  const crop = { x: 0, y: 0, width: 32, height: 32 };
  const run = signal => paintBlur(target, canvas, crop, 4, 75, "#c8c8c8", signal);
  let reads = 0, attempts = 0;
  try {
    window.Worker = class {
      constructor() { attempts++; }
      postMessage(input) {
        const source = input.source;
        Object.defineProperty(input, "source", { get() { reads++; return source; } });
        queueMicrotask(() => {
          controller.abort();
          this.onerror(new Error("Worker unavailable"));
        });
      }
      terminate() {}
    };
    await run(controller.signal);
    t.assert(!reads, "Cancelled worker task recomputed its pixels on the main thread");
    window.Worker = class { constructor() { attempts++; throw Error("Workers disabled"); } };
    await run(new AbortController().signal);
    const pixel = target.getContext("2d").getImageData(0, 0, 1, 1).data;
    t.assert(attempts === 2 && pixel.join() === "185,186,185,255", "Worker retry or local fallback failed");
    await run(new AbortController().signal);
    t.assert(attempts === 2, "Unavailable worker was started repeatedly");
    return { cancelledFallbackSkipped: true, workerRetried: true, fallbackColour: true };
  } finally {
    window.Worker = original;
  }
})();
