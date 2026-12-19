// Tauri can deliver a small cancel command before a large export payload.
(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { mockIPC, clearMocks } = await import("/node_modules/@tauri-apps/api/mocks.js");
  const { React, createRoot } = await t.testReact();
  const { createDefaultDocument } = await import("/src/editor-model.ts");
  const key = "yingkuang-session-v2", saved = localStorage.getItem(key);
  const paths = ["early.jpg", "later.jpg"];
  localStorage.setItem(key, JSON.stringify({
    paths, checkedPaths: paths, activePath: paths[0],
    documentsByPath: Object.fromEntries(paths.map(path => [path, createDefaultDocument()])),
    exportSettings: { directory: "/output", range: "all" },
  }));
  const cancelled = new Set(), admitted = new Set(), completed = [];
  let deliver, stops = 0, holdCheck = false, finishCheck;
  mockIPC((name, args) => {
    if (name === "inspect_images_resilient") return {
      items: args.paths.map(path => ({
        id: path, path, fileName: path, width: 600, height: 400, megapixels: 0.24,
        thumbnailDataUrl: "/demo.jpg", metadata: {},
      })), failures: [],
    };
    if (name === "load_editor_photo") return "/demo.jpg";
    if (name === "begin_export_task") admitted.add(args.runId);
    if (name === "preflight_export") {
      const result = { ready: true, errors: [], warnings: [] };
      if (!holdCheck) return result;
      return new Promise(resolve => { finishCheck = () => resolve(result); });
    }
    if (name === "cancel_export") {
      stops++;
      if (admitted.has(args?.runId)) cancelled.add(args.runId);
    }
    if (name === "export_images") return new Promise(resolve => {
      const { runId, request } = args;
      deliver = () => {
        deliver = undefined;
        const stopped = cancelled.has(runId);
        if (!stopped) completed.push(...request.items.map(i => i.path));
        resolve({
          total: paths.length, succeeded: stopped ? 0 : paths.length, skipped: 0, failed: 0,
          cancelled: stopped, elapsedMs: 10, outputDirectory: "/output", failures: [], warnings: [],
        });
      };
    });
  }, { shouldMockEvents: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const q = selector => host.querySelector(selector);
  const start = async () => {
    await t.openExport(host, "all");
    q(".export-dialog-footer .primary").click();
    await t.waitFor(() => deliver && q(".progress-dialog button:enabled"), "Missing pending export");
  };
  try {
    const { default: App } = await import(`/src/App.tsx?cancel-order=${Date.now()}`);
    root.render(React.createElement(App));
    await t.waitFor(() => q('[aria-label="导出照片"]:enabled'), "Editor did not restore");
    await start();
    q(".progress-dialog button").click();
    await t.waitFor(() => stops === 1, "Cancel did not reach the desktop");
    deliver();
    await t.waitFor(() => q(".result-dialog"), "Cancel did not settle");
    t.assert(completed.length === 0, "Both photos written after cancel arrived before the export payload");
    t.assert(q(".result-dialog").textContent.includes("未处理 2 张"), "Missing unprocessed count");
    [...q(".result-dialog").querySelectorAll("button")].find(b => b.textContent === "关闭").click();
    await t.frame();
    await start();
    deliver();
    await t.waitFor(() => q(".result-dialog"), "Next export did not finish");
    t.assert(completed.join() === paths.join(), "Previous cancel affected the next batch");
    [...q(".result-dialog").querySelectorAll("button")].find(b => b.textContent === "关闭").click();
    await t.frame();
    holdCheck = true;
    await t.openExport(host, "all");
    q(".export-dialog-footer .primary").click();
    await t.waitFor(() => finishCheck, "Missing preflight");
    const stop = q(".export-dialog-footer .secondary:enabled");
    t.assert(stop?.textContent.includes("停止预检"), "No way to stop a long preflight");
    stop.click();
    await t.waitFor(() => stops === 2, "Preflight stop not sent");
    finishCheck();
    await t.waitFor(() => !q('.export-dialog[aria-busy="true"]'), "Preflight did not settle");
    t.assert(!deliver && !q(".progress-dialog"), "Late preflight started a cancelled batch");
    return { earlyCancel: true, nextBatch: completed.length, preflightStop: true };
  } finally {
    deliver?.();
    root.unmount();
    host.remove();
    clearMocks();
    saved === null ? localStorage.removeItem(key) : localStorage.setItem(key, saved);
  }
})();
