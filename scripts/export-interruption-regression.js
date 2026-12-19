// Drive the real export dialog. Fail the cancel transport separately from
// losing the result of an already-running native job.
(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { mockIPC, clearMocks } = await import("/node_modules/@tauri-apps/api/mocks.js");
  const { emit } = await import("/node_modules/@tauri-apps/api/event.js");
  const { React, createRoot } = await t.testReact();
  const key = "yingkuang-session-v2", saved = localStorage.getItem(key);
  const paths = Array.from({ length: 10 }, (_, i) => "interrupt-" + i + ".jpg");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const q = s => host.querySelector(s);
  const button = label => [...host.querySelectorAll("button")].find(b => b.textContent.trim() === label);
  let job, failedCancel = true, stops = 0, calls = 0;
  mockIPC((cmd, args) => {
    if (cmd === "inspect_images_resilient") return {
      items: args.paths.map(path => ({
        id: path, path, fileName: path, width: 600, height: 400, metadata: {}, thumbnailDataUrl: "/demo.jpg",
      })), failures: [],
    };
    if (cmd === "load_editor_photo") return "/demo.jpg";
    if (cmd === "list_fonts") return { fonts: [], errors: [] };
    if (cmd === "preflight_export") return { ready: true, warnings: [], errors: [] };
    if (cmd === "export_images") return new Promise((resolve, reject) => {
      calls++;
      job = { resolve, reject, runId: args.runId };
    });
    if (cmd === "cancel_export") {
      stops++;
      if (failedCancel) throw Error("Cancel IPC unavailable");
    }
  }, { shouldMockEvents: true });
  const progress = async n => {
    await emit("export-progress", {
      current: n, completed: n, total: 10, succeeded: n, failed: 0, skipped: 0, fileName: paths[n-1],
      stage: "completed-item", runId: job.runId,
    });
    await t.frame();
    return q(".progress-stats").textContent;
  };
  async function start(index) {
    await t.openExport(host, "all");
    q(".export-dialog-footer .primary").click();
    await t.waitFor(() => calls === index && q(".progress-dialog button:enabled"), "Missing export");
  }
  try {
    localStorage.setItem(key, JSON.stringify({ paths, activePath: paths[0], checkedPaths: paths,
      exportSettings: { directory: "/output", range: "all" } }));
    const { default: App } = await import("/src/App.tsx?interruption=" + Date.now());
    root.render(React.createElement(App));
    await t.waitFor(() => q('[aria-label="导出照片"]:enabled'), "Not ready");
    await start(1);
    await progress(1);
    button("取消后续任务").click();
    await t.waitFor(() => stops === 1 && q(".progress-dialog button:enabled"), "Cannot retry failed cancel");
    const updated = await progress(8);
    job.resolve({ elapsedMs: 1, total: 10, cancelled: false, failed: 0, succeeded: 10,
      skipped: 0, outputDirectory: "/output", failures: [], warnings: [] });
    await t.waitFor(() => q(".result-dialog"), "Completed export lost its receipt");
    const finished = q(".result-stats strong").textContent;
    button("关闭").click();
    await t.frame();
    failedCancel = false;
    await start(2);
    await progress(8);
    button("取消后续任务").click();
    await t.waitFor(() => stops === 2, "Missing stop request");
    job.reject(Error("Worker reply interrupted"));
    await t.waitFor(() => q(".result-dialog"), "Lost the result dialog");
    const receipt = q(".result-dialog").innerText;
    t.assert(updated.includes("成功 8") && finished === "10" && q(".result-stats strong").textContent === "8" &&
      receipt.includes("2 张") &&
      !receipt.includes("未处理 10 张") && !button("重试失败项"),
      "Lost progress on rejected stop or worker interruption " + JSON.stringify({updated, finished, receipt}));
    return { failedCancelCanContinue: true, knownSuccesses: 8, uncertain: 2 };
  } finally {
    job?.reject(Error("fixture finished"));
    root.unmount();
    host.remove();
    clearMocks();
    if (saved === null) localStorage.removeItem(key);
    else localStorage.setItem(key, saved);
  }
})();
