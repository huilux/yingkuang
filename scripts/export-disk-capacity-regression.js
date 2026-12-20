(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { mockIPC, clearMocks } = await import("/node_modules/@tauri-apps/api/mocks.js");
  const { React, createRoot } = await t.testReact();
  const { createDefaultDocument } = await import("/src/editor-model.ts");
  const key = "yingkuang-session-v2";
  const saved = localStorage.getItem(key);
  const paths = ["disk-a.jpg", "disk-b.jpg"];
  let preflights = 0;
  mockIPC((command, args) => {
    if (command === "inspect_images_resilient") return {
      items: args.paths.map(path => ({
        id: path, path, fileName: path, width: 6000, height: 4000,
        megapixels: 24, thumbnailDataUrl: "/demo.jpg", metadata: {},
      })), failures: [],
    };
    if (command === "load_editor_photo") return "/demo.jpg";
    if (command === "list_fonts") return { fonts: [], errors: [] };
    if (command === "available_disk_space") return 1024 * 1024;
    if (command === "preflight_export") {
      preflights++;
      return { ready: true, errors: [], warnings: [] };
    }
  }, { shouldMockEvents: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const button = text => [...host.querySelectorAll("button")].find(item => item.textContent.includes(text));
  try {
    localStorage.setItem(key, JSON.stringify({
      paths, activePath: paths[0], checkedPaths: paths,
      documentsByPath: Object.fromEntries(paths.map(path => [path, createDefaultDocument()])),
      exportSettings: { directory: "/external/output", range: "all", format: "jpeg", longEdge: 1200 },
    }));
    const { default: App } = await import("/src/App.tsx?disk-capacity=" + Date.now());
    root.render(React.createElement(App));
    await t.waitFor(() => host.querySelector('[aria-label="导出照片"]:enabled'), "Editor did not restore");
    host.querySelector('[aria-label="导出照片"]').click();
    await t.waitFor(() => host.querySelector(".export-dialog"), "Export dialog missing");
    button("预检并开始导出").click();
    await t.waitFor(() => host.querySelector(".export-dialog [role=alert]"), "Disk warning missing");
    const text = host.querySelector(".export-dialog [role=alert]").textContent;
    t.assert(text.includes("输出目录") && text.includes("可用空间"), "Disk warning has no actionable message");
    t.assert(preflights === 0, "Preflight started before the disk warning was acknowledged");
    return { warnedBeforePreflight: true, preflights };
  } finally {
    root.unmount(); host.remove(); clearMocks();
    if (saved === null) localStorage.removeItem(key); else localStorage.setItem(key, saved);
  }
})();
