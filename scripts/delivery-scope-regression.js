// Same set, four jobs: review, inspect, create a contact page, deliver multiple sizes.
(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { mockIPC, clearMocks } = await import("/node_modules/@tauri-apps/api/mocks.js");
  const resource = (name) =>
    performance.getEntriesByType("resource").find((entry) => entry.name.includes(`/deps/${name}.js?`)).name;
  const { default: React } = await import(resource("react"));
  const {
    default: { createRoot },
  } = await import(resource("react-dom_client"));
  const keys = ["yingkuang-session-v2", "yingkuang-ui-preferences-v1", "yingkuang-export-presets-v1"];
  const saved = keys.map((key) => localStorage.getItem(key));
  keys.forEach((key) => localStorage.removeItem(key));
  const photos = ["Coast", "Palm", "Square", "Wide"].map((name, i) => ({
    id: name,
    fileName: name + ".jpg",
    path: "/scope/" + name + ".jpg",
    width: 3840,
    height: 2560,
    thumbnailDataUrl: "/demo.jpg",
    megapixels: 9.8,
    sourceRevision: "hash-" + name,
    metadata: {
      camera: "Studio",
      iso: "ISO" + (i + 1) * 100,
      aperture: "f/4",
      focalLength: "24mm",
      capturedDate: "2026-10-08",
    },
  }));
  const paths = photos.map((p) => p.path);
  localStorage.setItem(
    keys[0],
    JSON.stringify({
      paths,
      activePath: paths[0],
      checkedPaths: [paths[0], paths[2], paths[3]],
      exportSettings: { range: "selected", directory: "/output" },
    }),
  );
  const requests = [];
  const samples = [];
  mockIPC(
    (command, args) => {
      if (command === "inspect_images_resilient")
        return { items: photos.filter((p) => args.paths.includes(p.path)), failures: [] };
      if (command === "load_editor_photo") return "/demo.jpg";
      if (command === "list_fonts") return { fonts: [], errors: [] };
      if (command === "preview_jpeg") {
        samples.push(args.request);
        return {dataUrl:"/demo.jpg",beforeDataUrl:"/demo.jpg",bytes:1024,width:2400,height:1800,quality:85};
      }
      if (command === "preflight_export") return { ready: true, warnings: [], errors: [] };
      if (command === "export_images") {
        requests.push(args.request);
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
  const query = (selector) => host.querySelector(selector);
  const label = (name) => query(`button[aria-label="${name}"]`);
  const session = () => JSON.parse(localStorage.getItem(keys[0]));
  const button = (text) => [...host.querySelectorAll("button")].find((el) => el.textContent.trim() === text);
  const press = (node, key, extra = {}) =>
    node.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...extra }));
  const select = async (name, value) => {
    const node = query(`select[aria-label="${name}"]`);
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(node, value);
    node.dispatchEvent(new Event("change", { bubbles: true }));
    await t.frame();
  };
  try {
    const { default: App } = await import(`/src/App.tsx?scope=${Date.now()}`);
    root.render(React.createElement(App));
    await t.waitFor(
      () => query(".design-canvas") && host.querySelectorAll(".photo-row").length === 4,
      "Scope fixture missing",
    );
    const original = JSON.stringify(session().documentsByPath);
    await t.photoFilters(host);
    t.change(query('[aria-label="搜索照片文件名"]'), "Palm");
    await t.frame();
    const photo = label("预览 Palm.jpg");
    photo.focus();
    press(photo, "a", { ctrlKey: true });
    await t.frame();
    for (const key of ["Delete", "Backspace"]) press(photo, key);
    const checkbox = label("取消勾选 Palm.jpg");
    checkbox.focus();
    press(checkbox, "a", { metaKey: true });
    press(checkbox, "Delete");
    await t.frame();
    t.assert(
      JSON.stringify(session().documentsByPath) === original && session().checkedPaths.length === 4,
      "Filmstrip shortcuts affected watermarks or lost hidden picks",
    );
    t.assert(
      session().activePath === paths[0] &&
        query(".outside-filter") &&
        query(".photo-selection-summary").textContent.includes("筛选外 3"),
      "Hidden editor or checked scope not shown",
    );
    await t.photoFilters(host);
    button("按此顺序预览").click();
    await t.waitFor(() => query(".result-preview-canvas"), "List preview did not open");
    t.assert(
      query(".result-preview-title").textContent.includes("Palm") &&
        query(".preview-navigation").textContent.includes("1 / 1"),
      "Wrong preview members",
    );
    const deliver = query(".review-export");
    t.assert(deliver.textContent.includes("1 张成品"), "Review action shows the wrong count");
    deliver.focus();
    deliver.click();
    await t.waitFor(() => query(".export-dialog"), "Review could not open delivery");
    t.assert(
      query(".export-destination .selected").textContent.includes("筛选结果 1") &&
        query(".export-output-summary").textContent.includes("Palm") &&
        query(".result-preview-backdrop").inert && requests.length === 0,
      "Review changed the scope, started a job, or left preview interactive",
    );
    press(document.activeElement, "Escape");
    await t.frame();
    t.assert(!query(".export-dialog") && document.activeElement === deliver &&
        query(".result-preview-title").textContent.includes("Palm"), "Cancel lost preview position or focus");
    await select("预览范围", "all");
    press(query(".result-preview-canvas"), "e", { metaKey: true });
    await t.waitFor(() => query(".export-dialog"), "Command-E from preview did not open export");
    t.assert(query(".export-destination .selected").textContent.includes("全部 4") &&
      session().exportSettings.range === "selected", "Preview overwrote project delivery preference");
    t.assert(query(".proof-navigation").textContent.includes("2 / 4") &&
      query(".export-output-summary").textContent.includes("Palm"), "Proof ignored the photo open in preview");
    label("下一张导出样例").click();
    await t.frame();
    await t.waitFor(()=>query(".export-layout-image img")?.alt.includes("Square"), "Proof did not switch photos");
    t.assert(query(".export-output-summary").textContent.includes("Square") &&
      query("#export-title").textContent.includes("4 张"), "Changing a proof changed the queue or left an old filename");
    query(".export-compression summary").click();
    await t.frame();
    button("生成实际 JPEG 压缩预览").click();
    await t.waitFor(()=>samples.length===1 && query(".compression-preview-images"), "Proof not encoded");
    t.assert(samples[0].items.length===1 && samples[0].items[0].path===paths[2] &&
      samples[0].items[0].sourceRevision==="hash-Square", "Proof request targeted the wrong photo");
    label("上一张导出样例").click();
    await t.frame();
    t.assert(!query(".compression-preview-images"),"Old JPEG proof leaked to another photo");
    button("当前预览").click();
    await t.frame();
    t.assert(query(".export-output-summary").textContent.includes("Palm") &&
      session().activePath === paths[0], "Current preview was confused with the editor's active photo");
    query("[data-export-close]").click();
    await t.frame();
    label("关闭成品预览").click();
    await t.frame();
    t.assert(session().activePath === paths[0], "List preview changed the editor");
    label("检查照片").click();
    await t.waitFor(() => query(".photo-issues-dialog"), "Photo check unavailable");
    button("筛选结果 1").click();
    await t.waitFor(
      () => query(".photo-check-summary").textContent.includes("已检查 1 张"),
      "Check included hidden items",
    );
    button("返回编辑").click();
    await t.frame();
    label("拼图").click();
    await t.waitFor(() => query(".contact-sheet-dialog"), "Sheet missing");
    await select("拼图照片范围", "filtered");
    t.assert(query(".contact-sheet-dialog").textContent.includes("1 张照片 · 1 页"), "Wrong contact count");
    button("预检并导出拼图").click();
    await t.waitFor(() => query(".result-dialog"), "Filtered contact export failed");
    const page = requests[0].items[0].contactSheet;
    t.assert(
      page.items.length === 1 && page.items[0].path === paths[1] && page.items[0].sourceRevision === "hash-Palm",
      "Wrong contact source",
    );
    query('.result-dialog [aria-label="关闭"]').click();
    await t.frame();
    await t.openExport(host, "selected");
    t.assert(query(".export-filter-notice").textContent.includes("3"), "Hidden checked count not explained");
    button("筛选结果 1").click();
    await t.frame();
    query(".preset-multiple-toggle").click();
    await t.frame();
    const preset = (name) => query(`input[aria-label="导出规格 ${name}"]`);
    // Compare the same screen position after the dialog's entrance translation.
    // Two animation frames may still be inside the 170 ms transition.
    await t.waitFor(() => !query(".export-dialog").getAnimations().some(
      animation => animation.animationName === "lift-tools" && animation.playState === "running",
    ), "Export dialog did not settle");
    const y = preset("高清留存").getBoundingClientRect().top;
    preset("社交分享").click();
    await t.frame();
    t.near(preset("高清留存").getBoundingClientRect().top, y, "Choosing a preset moved the next one", 1);
    preset("高清留存").click();
    await t.frame();
    const summary = () => query(".export-output-summary").textContent;
    t.assert(
      summary().includes("社交分享-1.jpg") && summary().includes("2400 ×") && summary().includes("不保留元数据"),
      "Wrong social proof",
    );
    await select("预览导出规格", "高清留存");
    t.assert(
      summary().includes("高清留存-2.jpg") && !summary().includes("2400 ×") && summary().includes("基础拍摄信息"),
      "Archive did not update the whole proof",
    );
    preset("高清留存").click();
    await t.frame();
    t.assert(summary().includes("社交分享-1.jpg"), "Removed variant did not fall back");
    preset("高清留存").click();
    await t.frame();
    button("预检并开始导出").click();
    await t.waitFor(
      () => requests.length === 3 && query(".result-dialog"),
      "Filtered multi-preset output failed",
    );
    for (const request of requests.slice(1))
      t.assert(
        request.items.length === 1 &&
          request.items[0].path === paths[1] &&
          request.items[0].sourceRevision === "hash-Palm",
        "Filtered job exported the wrong photo or lost its revision",
      );
    t.assert(
      session().checkedPaths.length === 4 &&
        session().activePath === paths[0] &&
        session().exportSettings.range === "selected",
      "Temporary delivery changed project picks or saved range",
    );
    return {
      filmstripFocus: true,
      hiddenPicks: true,
      previewDeliveryAndCancel: true,
      proofMatchesFileAndRange: true,
      filteredPreviewCheckSheetExport: true,
      consistentPresetSummary: true,
    };
  } finally {
    root.unmount();
    host.remove();
    clearMocks();
    keys.forEach((key, i) =>
      saved[i] === null ? localStorage.removeItem(key) : localStorage.setItem(key, saved[i]),
    );
  }
})();
