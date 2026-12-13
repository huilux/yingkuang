(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { studioFixture } = await import("/scripts/studio-test-utils.js");
  const { q, all, host, click, press, button, cleanup, stored, paths } = await studioFixture(5);
  const ctl = (title) => q('[aria-label="' + title + '"]');
  const shell = q(".app-shell");
  const untouched = JSON.stringify(stored().checkedPaths);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const seen = new Set(),
    original = Element.prototype.animate;
  Element.prototype.animate = function (frames, options) {
    if (host.contains(this)) {
      if (this.closest(".grid-shot")) seen.add("grid");
      if (this.matches(".konva-stage") && frames[0].transform) seen.add("photo");
      if (this.matches(".layer-cursor")) seen.add("layer");
      if (this.matches(".template-preview")) seen.add("template");
      if (this.matches(".segment-fill")) seen.add("segment");
    }
    return original.call(this, frames, options);
  };
  const sleep = (n) => new Promise((r) => setTimeout(r, n));
  const surface = () => q(".design-canvas");
  const waitCanvas = () => t.waitFor(() => surface()?.dataset.photoReady === "true", "No photo");
  const change = (node, v) => {
    t.change(node, v);
    return t.frame();
  };
  try {
    await waitCanvas();
    await sleep(280);
    await click(q("#tab-template"));
    await t.waitFor(() => q(".template-card .template-preview img"), "No preview");
    await sleep(240);
    await click(ctl("模板列表视图"));
    await click(ctl("模板列表视图"));
    await sleep(230);
    if (!reduced) t.assert(seen.has("template"), "List and grid jumped between layouts");
    seen.clear();
    const active = q(".template-card.active");
    await click(all(".template-card").find((card) => card !== active));
    await t.frame();
    if (!reduced) t.assert(seen.has("photo"), "Template did not follow the photo");
    await press(surface(), "z", { ctrlKey: true });
    await sleep(260);
    await click(q("#tab-watermark"));
    const layers = all(".layer-main");
    await click(layers[0]);
    await sleep(160);
    await press(layers[0], "ArrowDown");
    t.assert(
      layers[1].getAttribute("aria-pressed") === "true" && document.activeElement === layers[1],
      "Moving one row changed focus without updating the active layer",
    );
    t.assert(
      q(".selected-layer-panel h2").textContent.includes(
        layers[1].querySelector("strong").textContent.split(" · ")[0],
      ),
      "Properties show previous layer",
    );
    if (!reduced) t.assert(seen.has("layer"), "Missing linked layer indicator");
    const tab = (title) => button(title, q(".inspector-property-nav"));
    await click(tab("排版"));
    const panel = q(".selected-layer-panel");
    panel.scrollTop = 130;
    await t.frame();
    const offset = panel.scrollTop;
    await click(tab("常用"));
    await click(tab("排版"));
    t.near(panel.scrollTop, offset, "Lost layout scroll on page switch", 1);
    await click(q("#tab-frame"));
    await click(q("#tab-watermark"));
    t.assert(tab("排版").getAttribute("aria-selected") === "true", "Changing tool forgot layout page");
    t.near(q(".selected-layer-panel").scrollTop, offset, "Changing tool lost the inspector scroll", 1);
    await press(surface(), "Escape");
    await sleep(240);
    seen.clear();
    await press(surface(), "g");
    await t.waitFor(() => q(".grid-cell img"), "No grid");
    await t.frame();
    if (!reduced) t.assert(seen.has("grid"), "No fitted photo to overview transition");
    await click(q(".raw-exif summary"));
    await change(ctl("查找 EXIF 字段"), "lens");
    await press(q(".grid-viewport"), "ArrowRight");
    t.assert(
      stored().activePath === paths[1] && ctl("查找 EXIF 字段").value === "lens",
      "Switching photos discarded the EXIF query",
    );
    await press(q(".grid-viewport"), "ArrowRight");
    t.assert(
      q(".raw-exif").textContent.includes("没有可用的 EXIF"),
      "Unavailable fields left stale EXIF data",
    );
    await press(q(".grid-viewport"), "ArrowLeft");
    t.assert(ctl("查找 EXIF 字段").value === "lens", "Returning to a tagged photo forgot the EXIF filter");
    await press(q(".grid-viewport"), "Enter");
    await waitCanvas();
    await t.frame();
    if (!reduced) t.assert(seen.has("photo"), "The selected thumbnail did not lead back to editing");
    await click(ctl("打开成品预览"));
    await t.waitFor(() => q(".result-preview-canvas")?.dataset.photoReady === "true", "No proof");
    await sleep(240);
    seen.clear();
    await press(q(".result-preview-canvas"), "y");
    await t.waitFor(() => q(".comparison-labels"), "No comparison");
    await t.frame();
    if (!reduced) t.assert(seen.has("photo"), "No camera transition when comparing");
    await press(q(".result-preview-canvas"), "Escape");
    await t.frame();
    await press(surface(), "k", { ctrlKey: true });
    await t.waitFor(() => q(".command-input input"), "Commands missing");
    const input = q(".command-input input");
    await press(input, "End");
    t.assert(
      q(".command-list button:last-of-type").getAttribute("aria-selected") === "true",
      "End lost last command",
    );
    await change(input, "crop");
    await press(input, "Home");
    t.assert(input.value === "crop", "Typing lost command text");
    await press(input, "Escape");
    t.assert(JSON.stringify(stored().checkedPaths) === untouched, "Navigation mutated batch checks");
    shell.dataset.motion = "off";
    seen.clear();
    await press(surface(), "g");
    await t.frame();
    await press(q(".grid-viewport"), "Enter");
    await t.frame();
    t.assert(!seen.size, "Disabled motion still played");
    return {
      reduced,
      templates: true,
      linkedLayers: true,
      layoutMemory: true,
      exif: true,
      camera: true,
      commands: true,
      noSelectionChanges: true,
    };
  } finally {
    Element.prototype.animate = original;
    cleanup();
  }
})();
