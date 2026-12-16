(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { studioFixture } = await import("/scripts/studio-test-utils.js");
  const prefs = "yingkuang-template-prefs-v2";
  const previous = localStorage.getItem(prefs);
  const { host, q, all, click, press, button, stored, paths, cleanup } = await studioFixture(3);
  const undo = () => click(q('[aria-label="撤销"]'));
  const card = id => q('[data-template-key="' + id + '"] .template-card');
  try {
    await click(q("#tab-template"));
    const before = JSON.stringify(stored().documentsByPath);
    const candidate = card("wide-float");
    candidate.focus();
    candidate.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
    await press(candidate, "Escape");
    await new Promise(resolve => setTimeout(resolve, 360));
    t.assert(!q(".template-tryout"), "Escape did not cancel the pending hover timer");
    candidate.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse" }));
    candidate.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
    await t.waitFor(() => q(".template-tryout img"), "Hover didn't show a temporary rendering");
    candidate.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse" }));
    await t.frame();
    t.assert(!q(".template-tryout"), "Leaving the card did not restore the canvas");
    await click(q(".template-shortcuts button:last-child"));
    await click(card("wide-float"));
    await click(card("blur-bottom"));
    const search = q('[aria-label="筛选模板"]');
    search.focus();
    t.change(search, "柔焦");
    await t.frame();
    await press(search, "Escape");
    t.assert(!search.value && q(".comparison-controls"), "Search Escape discarded the comparison");
    const menu = q(".template-menu summary");
    menu.focus();
    await click(menu);
    await press(menu, "Escape");
    t.assert(!q(".template-menu").open && q(".comparison-controls"), "Menu Escape discarded the comparison");
    await click(q(".comparison-controls button"));
    t.assert(q(".template-tryout b").textContent === "A", "Comparison failed to return to A");
    t.assert(JSON.stringify(stored().documentsByPath) === before && q('[aria-label="撤销"]').disabled,
      "A trial changed the document or the undo history");
    await click(q(".compare-apply"));
    await t.waitFor(() => stored().templateIdsByPath[paths[0]] === "wide-float", "Comparison did not commit A");
    await click(q(".template-shortcuts button:first-child"));
    const recent = card("wide-float");
    t.assert(recent, "Recently applied template not available");
    recent.dispatchEvent(new PointerEvent("pointerover", {bubbles:true, pointerType:"mouse"}));
    await t.waitFor(() => q(".template-tryout img"), "No hover before keyboard undo");
    await press(recent, "z", {ctrlKey:true});
    await t.waitFor(() => stored().templateIdsByPath[paths[0]] !== "wide-float", "Keyboard undo was lost");
    t.assert(!q(".template-tryout"), "The hover preview obscured the undone edit");
    await click(all(".photo-open-button")[2]);
    await click(q("#tab-watermark"));
    const missingCount = all(".layer-row[data-missing]").length;
    t.assert(missingCount > 1, "Missing EXIF fields not detected");
    await click(button("手动填写"));
    t.change(q(".metadata-form input"), "50mm");
    await t.frame();
    await click(button("应用到此照片"));
    t.assert(all(".layer-row[data-missing]").length === missingCount - 1, "Manual value not reflected in layers");
    await undo();
    t.assert(all(".layer-row[data-missing]").length === missingCount, "Manual entry did not undo");
    await click(button("隐藏缺失层"));
    t.assert(!q(".layer-missing"), "Hidden layers still require EXIF");
    await undo();
    await click(button("无参数模板"));
    t.assert(card("curated-minimal-rag") && !card("solid-white"), "Template filter ignores active EXIF dependencies");
    const untouched = JSON.stringify(stored().documentsByPath);
    await click(button("推荐"));
    t.assert(card("curated-minimal-rag") && !card("solid-white") && q(".template-suggestion-note"),
      "Suggestions ignored missing parameters");
    await click(button("推荐"));
    t.assert(card("solid-white") && JSON.stringify(stored().documentsByPath) === untouched,
      "Browsing suggestions changed the document or lost the full gallery");

    await t.openExport(host, "selected");
    await click(q("[data-export-close]"));
    await click(q(".photo-row.active .photo-check-button"));
    t.assert(q(".export-exclusion") && q('[aria-label="导出照片"]').textContent === "导出 2 张" &&
      q(".library-batch-button").textContent === "同步到 2 张", "Export or sync scope is misleading");
    await click(q(".photo-row.active .photo-check-button"));
    t.assert(!q(".export-exclusion") && q(".library-batch-button").textContent === "同步到 2 张",
      "Copy count should still exclude its source");
    return { trials: true, manualValues: true, missingLayers: true, batchScope: true };
  } finally {
    cleanup();
    if (previous === null) localStorage.removeItem(prefs);
    else localStorage.setItem(prefs, previous);
  }
})()
