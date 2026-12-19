// Compare the actual Konva nodes to the document sent by the export dialog.
// A pristine template alone cannot exercise a second pass after an edit.
(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { mockIPC, clearMocks } = await import("/node_modules/@tauri-apps/api/mocks.js");
  const resource = (name) =>
    performance.getEntriesByType("resource").find((e) => e.name.includes("/deps/" + name + ".js?")).name;
  const { default: React } = await import(resource("react"));
  const {
    default: { createRoot },
  } = await import(resource("react-dom_client"));
  const { builtInTemplates, calculateGeometry, layerPosition } = await import("/src/editor-model.ts");
  const { applyTemplateMode } = await import("/src/template-layout.ts");
  const { builtinFonts, ensureFontsLoaded } = await import("/src/font-library.ts");
  await ensureFontsLoaded(builtinFonts.map((font) => font.value));
  const find = (id) => builtInTemplates().find((tpl) => tpl.id === id);
  const key = "yingkuang-session-v2",
    saved = localStorage.getItem(key);
  const photo = {
    id: "row.jpg",
    path: "row.jpg",
    fileName: "row.jpg",
    width: 1500,
    height: 1000,
    megapixels: 1.5,
    thumbnailDataUrl: "/demo.jpg",
    metadata: { capturedAt: "2026:12:17 16:38:52" },
  };
  const rootNode = document.createElement("div");
  rootNode.style.cssText = "position:fixed;inset:0;z-index:2500";
  document.body.append(rootNode);
  let root,
    exported,
    exportCount = 0;
  const get = (selector) => rootNode.querySelector(selector);
  const stored = () => JSON.parse(localStorage.getItem(key)).documentsByPath[photo.path];
  mockIPC(
    (command, args) => {
      if (command === "inspect_images_resilient") return { items: [photo], failures: [] };
      if (command === "list_fonts") return { fonts: [], errors: [] };
      if (command === "load_editor_photo") return "/demo.jpg";
      if (command === "preflight_export") return { ready: true, total: 1, errors: [], warnings: [] };
      if (command === "export_images") {
        exported = args.request.items[0];
        exportCount++;
        return {
          total: 1,
          succeeded: 1,
          failed: 0,
          skipped: 0,
          cancelled: false,
          outputDirectory: "/out",
          failures: [],
          warnings: [],
        };
      }
    },
    { shouldMockEvents: true },
  );
  const open = async (doc) => {
    root?.unmount();
    exported = undefined;
    localStorage.setItem(
      key,
      JSON.stringify({
        paths: [photo.path],
        activePath: photo.path,
        checkedPaths: [photo.path],
        documentsByPath: { [photo.path]: doc },
        exportSettings: { directory: "/out", range: "current", format: "png", size: "original" },
      }),
    );
    const { default: App } = await import("/src/App.tsx?layout-edits=" + Date.now());
    root = createRoot(rootNode);
    root.render(React.createElement(App));
    await t.waitFor(
      () => get(".design-canvas") && !get('[aria-label="项目管理"]')?.disabled,
      "Layout editor did not load",
    );
    get("#tab-watermark").click();
    await t.frame();
    return t.context(rootNode);
  };
  const select = async (name, add = false) => {
    get('[aria-label="选择图层 ' + name + '"]').dispatchEvent(
      new MouseEvent("click", { bubbles: true, shiftKey: add }),
    );
    await t.frame();
  };
  const number = async (label, value) => {
    const input = get('input[aria-label="' + label + '"]');
    input.focus();
    t.change(input, value);
    await t.frame();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await t.frame();
  };
  const enterGroup = async () => {
    const target = [...rootNode.querySelectorAll("button")].find((b) => b.textContent.trim() === "进入组内编辑");
    t.assert(target, "Missing inside-group command");
    target.click();
    await t.frame();
  };
  const verifyOutput = async (editor) => {
    const { layoutWatermarkText } = await import("/src/watermark-text.ts");
    await t.openExport(rootNode, "current");
    const start = [...rootNode.querySelectorAll(".export-dialog button")].find((b) =>
      b.textContent.includes("开始导出"),
    );
    t.assert(start && !start.disabled, "Edited row blocked at export");
    start.click();
    await t.waitFor(() => exported && get(".result-dialog"), "Missing export request after a row edit");
    const geometry = calculateGeometry(photo, exported.document);
    for (const layer of exported.document.layers) {
      const node = editor.world.findOne("#" + layer.id);
      if (!layer.visible) {
        t.assert(!node, "Unexpected visible layer " + layer.id);
        continue;
      }
      if (layer.source === "custom" && !layer.customValue.trim()) continue;
      t.assert(node, "Missing screen layer " + layer.id);
      const { x, y } = layerPosition(layer, geometry);
      const box = layoutWatermarkText(layer, layer.customValue);
      t.near(x, node.x(), layer.id + " export X", 0.01);
      t.near(y, node.y(), layer.id + " export Y", 0.01);
      t.near(box.width, node.findOne("Text").width(), layer.id + " export width", 0.01);
      t.near(box.height, node.findOne("Text").height(), layer.id + " export height", 0.01);
    }
  };
  try {
    const note = applyTemplateMode(
      find("solid-white").layouts.landscape,
      find("curated-film-polaroid"),
      photo,
      "layers",
    );
    const ctx = await open(note);
    await select("手写短句");
    await select("拍摄日期", true);
    await t.watermarkPage(rootNode, "排版");
    const node = (id) => ctx.world.findOne("#" + id);
    get('.basic-alignment-actions [aria-label="左对齐"]').click();
    await t.frame();
    const positions = ["title", "date"].map((id) => node(id).x());
    t.near(
      positions[0] - node("title").findOne("Text").width() / 2,
      positions[1] - node("date").findOne("Text").width() / 2,
      "Fitted selection left edges",
      0.01,
    );
    await t.watermarkPage(rootNode, "常用");
    for (let step = 0; step < 7; step++) {
      await number("透明度数值", 99 - step);
      t.near(node("title").x(), positions[0], "Opacity moved the title", 0.01);
      t.near(node("date").x(), positions[1], "Opacity moved the date", 0.01);
    }
    await verifyOutput(ctx);
    const tight = structuredClone(note);
    tight.regions.bottom.extra = 1;
    Object.assign(tight.layers[0], { customValue: "Hi", x: 0.72, y: 0.6, fontSize: 30 });
    const vertical = await open(tight);
    await select("手写短句");
    await select("拍摄日期", true);
    await t.watermarkPage(rootNode, "排版");
    get('.basic-alignment-actions [aria-label="顶部对齐"]').click();
    await t.frame();
    await verifyOutput(vertical);
    photo.width = 1000;
    const palette = await open(find("curated-editorial-pantone-card").layouts.landscape);
    await select("六色标本条");
    await number("色块高度数值", 35);
    const options = stored().layers.find((l) => l.id === "swatches").paletteOptions;
    t.assert(
      options.swatchWidth === 196 && options.swatchHeight === 35,
      "Changing the height overwrote authored width",
    );
    await t.watermarkPage(rootNode, "排版");
    const target = get('select[aria-label="对齐到"]');
    target.value = "photo";
    target.dispatchEvent(new Event("change", { bubbles: true }));
    await t.frame();
    get('.basic-alignment-actions [aria-label="水平居中"]').click();
    await t.frame();
    t.near(
      palette.world.findOne("#swatches").findOne("Text").width(),
      1000,
      "Recentering dropped the width limit",
      0.01,
    );
    // With only ISO and the date present, the wider lower row moves the
    // upper row. Both must retain that final anchor across a keyboard nudge.
    const nudge = async () => {
      const canvas = get(".design-canvas");
      canvas.focus();
      canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
      await t.frame();
    };
    photo.metadata = { make: "SONY", iso: "ISO125", capturedAt: "2026:12:17 16:38:52" };
    const gear = await open(find("wm-003").layouts.landscape);
    for (const name of ["相机品牌", "感光度", "拍摄日期"]) await select(name, name !== "相机品牌");
    const coords = () => ["brand", "iso", "capturedDate"].map((id) => gear.world.findOne("#" + id).x());
    const initial = coords();
    await nudge();
    coords().forEach((x, i) => t.near(x - initial[i], 1, "Nudge split two linked rows", 0.01));

    photo.metadata = {
      ...photo.metadata,
      make: "OM DIGITAL SOLUTIONS",
      model: "OM-1MarkII",
      focalLength: "500mm",
      aperture: "f/5.6",
      shutter: "1/32000s",
      iso: "ISO102400",
    };
    const longMetadata = { ...photo.metadata };
    const locked = structuredClone(find("wm-003").layouts.landscape);
    for (const layer of locked.layers) if (layer.groupId === "exposure") layer.locked = true;
    const lockedEditor = await open(locked);
    await select("相机品牌");
    const before = lockedEditor.world.findOne("#iso").x();
    await nudge();
    t.near(lockedEditor.world.findOne("#iso").x(), before, "Locked exposure moved", 0.01);
    t.assert(stored().layers.find((l) => l.id === "iso").fontSize === 39, "Locked font size changed");

    // A partial alignment must not discard the shared fit or modify a
    // locked group's positions. Omit the model to leave the left column free.
    photo.metadata = { ...photo.metadata, model: "" };
    const aligned = await open(locked);
    const lockedWidth = aligned.world.findOne("#iso").findOne("Text").width();
    const lockedX = aligned.world.findOne("#iso").x();
    await select("相机品牌");
    await t.watermarkPage(rootNode, "排版");
    const ref = get('select[aria-label="对齐到"]');
    ref.value = "photo";
    ref.dispatchEvent(new Event("change", { bubbles: true }));
    await t.frame();
    get('.basic-alignment-actions [aria-label="左对齐"]').click();
    await t.frame();
    t.near(aligned.world.findOne("#iso").findOne("Text").width(), lockedWidth, "Alignment lost row fitting", 0.01);
    t.near(aligned.world.findOne("#iso").x(), lockedX, "Alignment moved locked ISO", 0.01);
    await verifyOutput(aligned);

    photo.metadata = { ...photo.metadata, model: "OM-1MarkII", iso: "ISO51200" };
    const sub = await open(find("wm-006").layouts.landscape);
    await select("焦距");
    await t.watermarkPage(rootNode, "排版");
    await number("占用宽度百分比", 40);
    t.assert(
      stored().distributions.some((r) => r.sections?.some((s) => s.ratio === 0.4)),
      "Subgroup width not saved",
    );
    const iso = sub.world.findOne("#iso");
    const right = iso.x() + iso.findOne("Text").width() / 2;
    t.near(right, calculateGeometry(photo, stored()).width - 44, "ISO escaped its outer inset", 0.01);
    const modelWidth = sub.world.findOne("#camera").findOne("Text").width();
    await select("机身型号");
    get('[title="锁定所选"]').click();
    await t.frame();
    t.near(sub.world.findOne("#camera").findOne("Text").width(), modelWidth, "Locking changed row fit", 0.01);
    await verifyOutput(sub);

    const pill = find("curated-blur-dual-pill").layouts.landscape;
    photo.metadata = { iso: "ISO125" };
    const single = await open(pill);
    await select("ISO", true);
    await enterGroup();
    t.assert(get('[data-layer-id="iso"].selected'), "Group edit lost its clicked member");
    const start = single.world.findOne("#iso").x();
    await nudge();
    t.near(single.world.findOne("#iso").x(), start + 1, "ISO nudge", 0.01);
    for (const id of ["sep-1", "sep-2", "sep-3"]) t.assert(!single.world.findOne("#" + id), "Orphan separator " + id);
    await verifyOutput(single);

    photo.metadata = { focalLength: "60mm", aperture: "f/5.6", shutter: "1s" };
    const released = await open(pill);
    await select("快门");
    await t.watermarkPage(rootNode, "排版");
    get('[aria-label="解除固定范围"]').click();
    await t.frame();
    await enterGroup();
    await t.watermarkPage(rootNode, "常用");
    const input = get('[aria-label="当前照片显示值"]');
    input.focus();
    t.change(input, "1/32000s");
    input.blur();
    await t.frame();
    const dots = ["focal", "sep-1", "aperture", "sep-2", "shutter"].map((id) => released.world.findOne("#" + id));
    for (const [i, layer] of dots.entries())
      if (i) {
        const previous = dots[i - 1];
        t.assert(
          layer.x() - layer.findOne("Text").width() / 2 > previous.x() + previous.findOne("Text").width() / 2,
          "Negative gap after changing shutter",
        );
      }
    await verifyOutput(released);
    const normal = {
      make: "SONY",
      model: "ILCE-7M4",
      camera: "ILCE-7M4",
      lens: "FE 50mm F1.4 GM",
      focalLength: "60mm",
      aperture: "f/5.6",
      shutter: "1/60s",
      iso: "ISO125",
      capturedAt: "2026:12:17 16:38:52",
    };
    const photoAlign = async (label) => {
      await t.watermarkPage(rootNode, "排版");
      const reference = get('select[aria-label="对齐到"]');
      reference.value = "photo";
      reference.dispatchEvent(new Event("change", { bubbles: true }));
      await t.frame();
      get('.basic-alignment-actions [aria-label="' + label + '"]').click();
      await t.frame();
    };
    // Missing slots must rejoin the original exposure row in reading order.
    photo.metadata = { iso: "ISO125" };
    const soft = await open(find("curated-lab-soft").layouts.landscape);
    await select("ISO");
    await enterGroup();
    await nudge();
    await select("快门");
    await t.watermarkPage(rootNode, "常用");
    const value = get('[aria-label="当前照片显示值"]');
    value.focus();
    t.change(value, "1/32000s");
    value.blur();
    await t.frame();
    const checkGap = (editor, a, b) => {
      const l = editor.world.findOne("#" + a),
        r = editor.world.findOne("#" + b);
      t.assert(
        r.x() - l.x() > (l.findOne("Text").width() + r.findOne("Text").width()) / 2,
        "Collision " + a + "/" + b,
      );
    };
    checkGap(soft, "shutter", "iso");
    await verifyOutput(soft);
    photo.width = 1500;
    photo.metadata = { capturedAt: normal.capturedAt };
    const pair = await open(find("wm-010").layouts.landscape);
    await select("拍摄日期");
    await t.watermarkPage(rootNode, "排版");
    get('[aria-label="解除固定范围"]').click();
    await t.frame();
    await t.watermarkPage(rootNode, "常用");
    await number("字号数值", 60);
    checkGap(pair, "capturedDate", "capturedTime");
    await verifyOutput(pair);
    photo.metadata = normal;
    const composite = await open(find("wm-004").layouts.landscape);
    await select("相机品牌");
    await select("拍摄日期", true);
    await photoAlign("水平居中");
    const x = composite.world.findOne("#brand").x();
    await t.watermarkPage(rootNode, "常用");
    await number("透明度数值", 99);
    t.near(composite.world.findOne("#brand").x(), x, "Editing opacity moved the maker", 0.01);
    await verifyOutput(composite);
    const partial = await open(find("wm-009").layouts.landscape);
    const cameraPair = () => ["gear", "lens"].map((id) => partial.world.findOne("#" + id).x());
    const initialPair = cameraPair();
    await select("相机型号");
    await enterGroup();
    await select("镜头型号", true);
    await photoAlign("水平居中");
    const alignedPair = cameraPair();
    t.near(
      alignedPair[1] - alignedPair[0],
      initialPair[1] - initialPair[0],
      "Centering split the camera and lens",
      0.01,
    );
    await nudge();
    cameraPair().forEach((x, i) => t.near(x - alignedPair[i], 1, "Nudging the aligned camera pair", 0.01));
    await verifyOutput(partial);
    const conflict = await open(find("wm-003").layouts.landscape);
    await select("机身型号");
    await photoAlign("右对齐");
    t.assert(get(".watermark-inspector .field-message")?.textContent.includes("重叠"), "Missing cross-group warning");
    await t.openExport(rootNode, "current");
    [...rootNode.querySelectorAll(".export-dialog button")].find((b) => b.textContent.includes("开始导出")).click();
    await t.waitFor(
      () => get(".export-issues")?.textContent.includes("重叠"),
      "Overlapping content escaped preflight",
    );
    t.assert(!exported && conflict.world.findOne("#gear"), "Invalid layout reached the native queue");
    photo.width = 1000;
    photo.metadata = { ...longMetadata };
    // Neither individual value exceeds its own limit, but their minimum
    // combined width exceeds the space available in the equipment column.
    const { resolveBrowserLayout } = await import("/src/browser-layout.ts");
    const { checkPhoto } = await import("/src/workspace/photo-checks.ts");
    const { prepareExportDocument } = await import("/src/browser-export-text.ts");
    const crowded = structuredClone(find("curated-editorial-zine-cover").layouts.landscape);
    const long = { ...photo, metadata: { ...photo.metadata, lens: "W".repeat(42), model: "W".repeat(42) } };
    const issues = await checkPhoto(
      new WeakMap(),
      long,
      resolveBrowserLayout(crowded, long),
      new AbortController().signal,
    );
    t.assert(
      issues.some((issue) => issue.blocking && issue.message.includes("所在行")),
      "Row overflow missing in batch review",
    );
    let stopped = false;
    try {
      prepareExportDocument(crowded, long);
    } catch (error) {
      stopped = error.message.includes("所在行");
    }
    t.assert(stopped, "Row overflow reached native export");
    return {
      exportMatchesEditor: true,
      continuousEdits: 7,
      paletteSizePreserved: true,
      lockedSizePreserved: true,
      subgroupRangePreserved: true,
      orphanDots: 0,
      exportsAfterEditing: exportCount,
      crossGroupConflictBlocked: true,
      linkedRowsStable: true,
      rowOverflowBlocked: true,
    };
  } finally {
    root?.unmount();
    rootNode.remove();
    clearMocks();
    if (saved === null) localStorage.removeItem(key);
    else localStorage.setItem(key, saved);
  }
})();
