(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { studioFixture } = await import("/scripts/studio-test-utils.js");
  const { host, stored, click, press, button, q, all, cleanup } = await studioFixture(4);
  const byLabel = (label) => q('input[aria-label="' + label + '"]');
  const field = (label) => q('select[aria-label="' + label + '"]');
  const select = async (label, value) => {
    const node = field(label);
    t.assert(node, label + " not found");
    node.value = value;
    node.dispatchEvent(new Event("change", { bubbles: true }));
    await t.frame();
  };
  let count = 0;
  async function testInput(node, next, expected = next) {
    t.assert(node && node.type === "number", "Missing number control " + next);
    const id = node.getAttribute("aria-label") || node.parentElement.textContent.trim();
    node.focus();
    await t.frame();
    const old = node.value;
    t.change(node, "");
    await t.frame();
    t.assert(node.value === "", id + " replaced an empty draft with " + node.value);
    t.change(node, "0" + next);
    await t.frame();
    t.assert(node.value === String(expected), id + " kept an extra zero: " + node.value);
    await press(node, "Escape");
    t.assert(node.value === old, id + " cancelled to " + node.value + ", expected " + old);
    count++;
  }
  try {
    await click(q("#tab-frame"));
    await testInput(q(".frame-section .slider-value input[type=number]"), "0.5");
    await testInput(byLabel("缩放比例"), "55");
    await click(q('[aria-label="拼图"]'));
    await t.waitFor(() => q(".contact-sheet-dialog"), "No collage");
    await testInput(byLabel("拼图页边距"), "5");
    await testInput(byLabel("拼图间隔"), "0");
    await click(q(".contact-custom-size summary"));
    await testInput(byLabel("拼图宽度"), "1500");
    await testInput(byLabel("拼图高度"), "1300");
    await click(q(".contact-custom-grid summary"));
    await testInput(byLabel("拼图列数"), "5");
    await testInput(byLabel("拼图行数"), "4");
    t.assert(
      q(".collage-styles [aria-pressed=true]").textContent.trim() === "自动",
      "Cancelling columns left a different pattern",
    );
    const margin = byLabel("拼图页边距");
    margin.focus();
    t.change(margin, "");
    await t.frame();
    t.change(margin, 5);
    await t.frame();
    margin.blur();
    await t.frame();
    t.assert(margin.value === "5" && stored().collages[0].layout.margin === 5, "Typed number did not commit");
    await click(q('[aria-label="撤销拼图操作"]'));
    t.assert(margin.value === "60", "One entry was not one step");
    margin.focus();
    t.change(margin, "");
    await t.frame();
    margin.blur();
    await t.frame();
    t.assert(margin.value === "60", "Leaving an empty field changed its original value");
    await click(q('[aria-label="关闭拼图窗口"]'));
    await t.openExport(host);
    await select("成品尺寸", "exact");
    await testInput(byLabel("精确成品宽度"), "1500");
    await testInput(byLabel("精确成品高度"), "1700");
    await select("成品尺寸", "long-edge");
    await testInput(
      all("input[type=number]").find(
        (n) => n.closest(".export-dialog") && n.parentElement.textContent.includes("成品长边像素"),
      ),
      "1200",
    );
    await click(q(".export-compression summary"));
    await click(byLabel("限制 JPEG 文件大小"));
    await testInput(byLabel("JPEG 目标大小"), "500");
    await testInput(byLabel("JPEG 最低质量"), "5");
    await click(q("[data-export-close]"));
    await t.photoFilters(host);
    for (const label of ["筛选 ISO 下限", "筛选 ISO 上限"]) {
      const input = byLabel(label);
      input.focus();
      t.change(input, "005");
      await t.frame();
      t.assert(input.value === "5", label + " retained a prefix");
      t.change(input, "");
      await t.frame();
      t.assert(input.value === "", label + " cannot be cleared");
      count++;
    }
    return { fields: count, decimal: true, zero: true, escape: true, emptyBlur: true, oneStepUndo: true };
  } finally {
    cleanup();
  }
})();
