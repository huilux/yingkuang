// Exercise failures through the real editor and command boundaries, without writing any photos.
(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { mockIPC, clearMocks } = await import("/node_modules/@tauri-apps/api/mocks.js");
  const resource = (name) =>
    performance.getEntriesByType("resource").find((entry) => entry.name.includes(`/deps/${name}.js?`)).name;
  const { default: React } = await import(resource("react"));
  const {
    default: { createRoot },
  } = await import(resource("react-dom_client"));
  const keys = [
    "yingkuang-session-v2",
    "yingkuang-ui-preferences-v1",
    "yingkuang-export-presets-v1",
    "yingkuang-import-directory-v1",
  ];
  const old = keys.map((key) => localStorage.getItem(key));
  const photos = ["a.jpg", "b.jpg", "broken.jpg"].map((path) => ({
    id: path,
    path,
    fileName: path,
    width: 1200,
    height: 800,
    megapixels: 0.96,
    thumbnailDataUrl: "/demo.jpg",
    metadata: { camera: "X-T5", iso: "ISO200" },
    sourceRevision: "v1",
  }));
  const session = () => JSON.parse(localStorage.getItem(keys[0]));
  localStorage.setItem(
    keys[0],
    JSON.stringify({
      paths: ["a.jpg"],
      activePath: "a.jpg",
      checkedPaths: ["a.jpg"],
      exportSettings: { directory: "/output", range: "current" },
    }),
  );
  localStorage.setItem(
    keys[1],
    JSON.stringify({
      version: 1,
      textScale: 1.3,
      libraryVisible: false,
      inspectorVisible: true,
      libraryWidth: 240,
      inspectorWidth: 332,
    }),
  );
  localStorage.removeItem(keys[2]);
  let fixed = false,
    changed = false;
  const inspected = [],
    outputs = [];
  mockIPC(
    (command, args) => {
      if (command === "plugin:dialog|open") return ["b.jpg", "broken.jpg"];
      if (command === "resolve_photo_paths") return { paths: args.paths, failures: [], ignored: 0 };
      if (command === "inspect_images_resilient") {
        inspected.push(...args.paths);
        const failures =
          !fixed && args.paths.includes("broken.jpg") ? [{ path: "broken.jpg", reason: "测试解码错误" }] : [];
        return {
          items: photos
            .filter((p) => args.paths.includes(p.path) && !failures.some((f) => f.path === p.path))
            .map((p) =>
              changed && p.path === "a.jpg"
                ? { ...p, sourceRevision: "v2", metadata: { camera: "Z 8", iso: "ISO6400" } }
                : p,
            ),
          failures,
        };
      }
      if (command === "load_editor_photo") return "/demo.jpg";
      if (command === "list_fonts") return { fonts: [], errors: [] };
      if (command === "preflight_export") {
        const conflict =
          changed && args.request.items.some((p) => p.path === "a.jpg" && p.sourceRevision !== "v2");
        return {
          ready: !conflict,
          changedSources: conflict ? ["a.jpg"] : [],
          errors: conflict ? ["原片内容已改变"] : [],
          warnings: [],
        };
      }
      if (command === "export_images") {
        outputs.push(args.request);
        return {
          total: 1,
          succeeded: 1,
          failed: 0,
          skipped: 0,
          cancelled: false,
          failures: [],
          warnings: [],
          outputDirectory: "/output",
        };
      }
    },
    { shouldMockEvents: true },
  );
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;inset:0;z-index:2500";
  document.body.append(host);
  const root = createRoot(host);
  const get = (selector) => host.querySelector(selector);
  const button = (text) => [...host.querySelectorAll("button")].find((el) => el.textContent.trim() === text);
  const draft = async () => {
    get("#tab-watermark").click();
    await t.frame();
    get(".parameter-picker-trigger").click();
    await t.frame();
    get('[data-parameter-source="custom"]').click();
    await t.frame();
    return get('textarea[aria-label="文字内容"]');
  };
  const send = async () => {
    await t.openExport(host, "current");
    button("预检并开始导出").click();
    await t.waitFor(() => get(".result-dialog"), "Draft output did not finish");
    get('.result-dialog [aria-label="关闭"]').click();
    await t.frame();
  };
  try {
    const { default: App } = await import(`/src/App.tsx?check-draft=${Date.now()}`);
    root.render(React.createElement(App));
    await t.waitFor(
      () => get(".design-canvas") && !get('[aria-label="项目管理"]').disabled,
      "Draft editor missing",
    );
    const before = JSON.stringify(session().documentsByPath);
    const input = await draft();
    t.assert(!input.value && document.activeElement === input, "Draft not focused");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await t.frame();
    t.assert(
      !get(".caption-draft") && before === JSON.stringify(session().documentsByPath),
      "Escape persisted empty caption",
    );
    await draft();
    await send();
    t.assert(
      before === JSON.stringify(session().documentsByPath) &&
        !JSON.stringify(outputs).includes("双击或在右侧修改文字"),
      "Hint leaked to output or draft entered history",
    );
    const text = await draft(),
      literal = "双击或在右侧修改文字";
    text.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(text, literal);
    text.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true, data: literal }));
    await t.frame();
    t.assert(before === JSON.stringify(session().documentsByPath), "Uncommitted IME candidate became content");
    text.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: literal }));
    await t.frame();
    t.assert(
      session().documentsByPath["a.jpg"].layers.at(-1).customValue === literal,
      "Explicitly authored literal was blocked",
    );
    get('[aria-label="撤销"]').click();
    await t.frame();
    t.assert(before === JSON.stringify(session().documentsByPath), "New caption was not undone in one edit");
    button("添加照片").click();
    await t.waitFor(() => get(".import-notice"), "Failure report disappeared");
    button("查看导入详情").click();
    await t.frame();
    t.assert(
      get(".import-report").textContent.includes("broken.jpg") &&
        get(".import-report").textContent.includes("测试解码错误"),
      "Failure path or reason missing",
    );
    fixed = true;
    get(".import-report .button.primary").click();
    await t.waitFor(() => session().paths.length === 3 && !get(".import-notice"), "Failed item did not rejoin");
    t.assert(
      inspected.filter((p) => p === "b.jpg").length === 1 &&
        inspected.filter((p) => p === "broken.jpg").length === 2 &&
        session().activePath === "b.jpg",
      "Retry inspected successful photos or stole focus",
    );
    get('[aria-label="预览 a.jpg"]').click();
    await t.frame();
    changed = true;
    await t.openExport(host, "current");
    button("预检并开始导出").click();
    await t.waitFor(() => button("核对原片"), "Changed original did not prompt");
    t.assert(outputs.length === 1, "Changed image was written");
    button("核对原片").click();
    await t.waitFor(() => get(".source-pair")?.textContent.includes("Z 8"), "No source comparison");
    const accept = button("重新载入并检查"),
      rect = accept.getBoundingClientRect();
    t.assert(
      accept.contains(document.elementFromPoint(rect.left + 10, rect.top + 10)),
      "Review dialog is covered by the export dialog",
    );
    accept.click();
    await t.frame();
    await send();
    t.assert(outputs.at(-1).items[0].sourceRevision === "v2", "Accepted revision was not exported");
    return {
      emptyDraftExcluded: true,
      imeCandidateExcluded: true,
      explicitLiteralPreserved: true,
      retryOnlyFailed: true,
      revisionConfirmed: true,
    };
  } finally {
    root.unmount();
    host.remove();
    clearMocks();
    keys.forEach((key, i) =>
      old[i] === null ? localStorage.removeItem(key) : localStorage.setItem(key, old[i]),
    );
  }
})();
