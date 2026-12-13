(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { studioFixture } = await import("/scripts/studio-test-utils.js");
  const { host, q, all, click, press, button, records, stored, cleanup } = await studioFixture(4);
  const control = (label) => q('[aria-label="' + label + '"]');
  const field = (label) => q('input[aria-label="' + label + '"]');
  const select = async (label, value) => {
    const native = q('select[aria-label="' + label + '"]');
    native.value = value;
    native.dispatchEvent(new Event("change", { bubbles: true }));
    await t.frame();
  };
  const type = async (label, value) => {
    const input = field(label);
    t.assert(input, "Missing " + label);
    input.focus();
    t.change(input, value);
    await t.frame();
    input.blur();
    await t.frame();
  };
  const fits = (node) => {
    t.assert(node, "Missing readout");
    const bounds = node.getBoundingClientRect();
    t.assert(
      bounds.width > 0 &&
        bounds.right <= innerWidth + 0.5 &&
        bounds.left >= -0.5 &&
        node.scrollWidth <= node.clientWidth + 1,
      "Clipped " +
        node.className +
        " " +
        [node.clientWidth, node.scrollWidth, bounds.left, bounds.right].join(","),
    );
  };
  const total = (node, count) => {
    t.assert(
      node?.title.includes(count),
      "Wrong exact pixel count. Expected " + count + ", saw " + node?.title,
    );
    t.assert(node.textContent.includes("像素") || node.title.includes("万像素"), "Missing short total");
  };
  const unchanged = JSON.stringify(stored().checkedPaths);
  try {
    total(q(".image-dimensions"), "2,457,600");
    total(q(".photo-open-button"), "2,457,600");
    fits(q(".image-dimensions"));
    await click(control("照片信息"));
    t.assert(q(".shot-details").textContent.includes("2,457,600 像素"), "Exact original total not visible");
    total(q(".shot-pixels"), "2,457,600");
    await click(control("照片信息"));
    await press(q(".design-canvas"), "g");
    await t.waitFor(() => q(".grid-viewport"), "Overview missing");
    total(q(".grid-cell"), "2,457,600");
    await press(q(".grid-viewport"), "Escape");
    await t.waitFor(() => !q(".photo-grid"), "Still in overview");
    await click(control("裁切与旋转"));
    await t.waitFor(() => field("选区宽度"), "Crop missing");
    await type("选区宽度", 960);
    await type("选区高度", 800);
    total(q(".crop-footer-info"), "768,000");
    total(q(".crop-readout"), "768,000");
    fits(q(".crop-footer-info"));
    await click(button("应用调整", q(".crop-dialog")));
    await t.waitFor(() => !q(".crop-dialog"), "Crop still open");
    total(q(".image-dimensions"), "768,000");
    total(q(".photo-open-button"), "768,000");
    await click(control("照片信息"));
    const details = q(".shot-details").textContent;
    t.assert(
      details.includes("768,000 像素") && details.includes("2,457,600 像素"),
      "Original and crop counts not separated",
    );
    await click(control("照片信息"));
    await click(control("打开成品预览"));
    await t.waitFor(() => q(".result-preview-canvas"), "Proof unavailable");
    const result = q(".preview-pixels");
    fits(result);
    const printed = result.title;
    t.assert(
      printed.includes("含框") && !printed.includes("2,457,600"),
      "Proof used the original after cropping",
    );
    await click(control("切换原图对比"));
    total(q(".preview-pixels"), "2,457,600");
    await click(control("切换原图对比"));
    await click(control("并排对比"));
    total(q(".comparison-labels span:first-child"), "2,457,600");
    const print = q(".comparison-labels span:last-child");
    t.assert(
      printed.includes(print.title) && print.textContent.includes("万像素"),
      "Compared label differs from the natural proof",
    );
    await click(control("关闭成品预览"));
    await t.waitFor(() => !q(".result-preview-dialog"), "Unable to leave proof");
    await t.openExport(host);
    await select("成品尺寸", "exact");
    await type("精确成品宽度", 1080);
    await type("精确成品高度", 1350);
    total(q(".proof-pixels"), "1,458,000");
    fits(q(".proof-pixels"));
    await select("成品尺寸", "long-edge");
    t.assert(!q(".proof-pixels").title.includes("1,458,000"), "Stale readout after changing delivery size");
    await click(q("[data-export-close]"));
    await click(control("拼图"));
    await t.waitFor(() => q(".contact-sheet-paper"), "No collage");
    total(q(".collage-output-size"), "4,320,000");
    total(q(".contact-custom-size summary"), "4,320,000");
    await click(q('[role=combobox][aria-label="常用成品尺寸"]'));
    const options = all(".select-menu [role=option]").filter(
      (o) => o.getAttribute("aria-disabled") !== "true",
    );
    t.assert(
      options.length === 12 &&
        options.every((node) => node.title.includes("像素") && node.textContent.includes("万像素")),
      "Dimensions missing in preset options",
    );
    await click(options.find((o) => o.textContent.includes("4K UHD")));
    total(q(".collage-output-size"), "8,294,400");
    total(q(".contact-output-summary span"), "8,294,400");
    fits(q(".collage-output-size"));
    await click(button("随照片", q(".contact-sheet-dialog")));
    const parts = q(".contact-sheet-paper").getAttribute("viewBox").split(" ").map(Number);
    const count = (parts[2] * parts[3]).toLocaleString("zh-CN");
    total(q(".source-measure"), count);
    total(q(".collage-output-size"), count);
    await click(q("#contact-tab-photo"));
    total(q(".collage-target small"), "768,000");
    const lines = all(".collage-target .shot-pixels > span");
    t.assert(lines.length === 2, "The size and the total must wrap independently");
    for (const line of lines) {
      fits(line);
      const range = document.createRange();
      range.selectNodeContents(line);
      t.assert(range.getClientRects().length === 1, "Pixel unit split from its value");
    }
    await click(control("拼图草稿列表"));
    total(q(".draft-open"), count);
    await click(control("全选拼图草稿"));
    await click(q(".draft-shelf footer button"));
    const item = q(".draft-description small");
    total(item, count);
    fits(item);
    t.assert(
      JSON.stringify(stored().checkedPaths) === unchanged && records[0].width === 1920,
      "Pixel labels changed sources or checks",
    );
    return {
      exact: true,
      source: true,
      crop: true,
      proof: true,
      variant: true,
      adaptive: true,
      options: options.length,
      smallWindow: [innerWidth, innerHeight],
    };
  } finally {
    cleanup();
  }
})();
