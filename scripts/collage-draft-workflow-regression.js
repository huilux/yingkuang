(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { studioFixture } = await import("/scripts/studio-test-utils.js");
  let failed = true;
  const {
    host,
    q,
    all,
    click,
    button,
    press,
    paths,
    restart,
    cleanup,
    previews,
    exports,
    preflights,
    records,
    stored,
  } = await studioFixture(4, { preflight: (_, n) => (failed && n === 2 ? "供测试的第二份预检失败" : "") });
  const control = (label) => q('[aria-label="' + label + '"]');
  const sheet = () => q(".contact-sheet-dialog");
  const stage = () => q(".contact-sheet-stage");
  const shelf = () => q(".draft-shelf");
  const sheets = () => stored().collages ?? [];
  const name = async (title) => {
    const field = control("草稿名称");
    t.assert(field, "Missing naming input");
    field.focus();
    t.change(field, title);
    await t.frame();
    await press(field, "Enter");
  };
  const open = async () => {
    await click(control("拼图"));
    await t.waitFor(() => sheet() && q(".collage-slot image"), "Editor not loaded", 12000);
  };
  const close = async () => {
    await click(control("关闭拼图窗口"));
    await t.waitFor(() => !sheet(), "Sheet did not close");
  };
  const checkbox = (title) => control("勾选拼图 " + title);
  const mode = () => q('select[aria-label="拼图照片样式"]');
  const assertFit = (element) => {
    const rect = element.getBoundingClientRect();
    t.assert(
      rect.width > 0 &&
        rect.left >= 0 &&
        rect.right <= innerWidth + 1 &&
        rect.top >= 0 &&
        rect.bottom <= innerHeight + 1,
      "Control clipped: " + element.outerHTML.slice(0, 100),
    );
  };
  try {
    const selected = JSON.stringify(stored().checkedPaths);
    await open();
    t.assert(!sheets().length, "Opening the editor created a phantom draft");
    await click(button("随照片", sheet()));
    await t.waitFor(
      () => sheets().length === 1 && sheets()[0].layout.sourceLayout === "rows",
      "First change not stashed",
    );
    await click(button("横拼", sheet()));
    await click(control("间隔 12 px"));
    await click(control("页边距 16 px"));
    await press(stage(), "s", { ctrlKey: true });
    await name("Alpha");
    await t.waitFor(() => shelf() && checkbox("Alpha"), "First draft not named");
    // A fractional change in the footer height re-samples every pixel of the
    // live SVG. Text preferences must leave its viewport in the same place.
    const shell = q(".app-shell");
    const paper = () => q(".contact-sheet-paper").getBoundingClientRect();
    const original = paper();
    const dialog = sheet().getBoundingClientRect();
    const windowControls = q(".window-controls").getBoundingClientRect();
    t.assert(dialog.top >= windowControls.bottom, "Native window controls intercept the collage dialog");
    t.near(dialog.left + dialog.width / 2, innerWidth / 2, "Off-center collage window horizontally");
    t.near(dialog.top + dialog.height / 2, innerHeight / 2, "Off-center collage window vertically");
    for (const size of [1, 1.15, 1.3]) {
      shell.classList.toggle("large-ui-text", size > 1);
      shell.style.setProperty("--ui-text-scale", size);
      await t.frame();
      const now = paper();
      for (const k of ["width", "height", "x", "y"]) {
        t.near(now[k], original[k], "UI text size moved collage " + k, 0.01);
      }
    }
    await click(q("#contact-tab-marks"));
    const mark = control("整图水印文字");
    mark.focus();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(mark, "Journal");
    mark.dispatchEvent(new Event("input", { bubbles: true }));
    await t.frame();
    mark.blur();
    await t.frame();
    await t.waitFor(() => sheets()[0].marks[0]?.customValue === "Journal", "Draft lost page lettering");
    await click(control("复制拼图"));
    await t.waitFor(
      () => sheets().length === 2 && q(".draft-title")?.textContent.includes("副本"),
      "Copy failed",
    );
    t.assert(control("撤销拼图操作").disabled, "Undo crossed draft boundary");
    await click(control("重命名拼图"));
    await name("Alpha");
    t.assert(q(".draft-question [role=alert]"), "Duplicate title not flagged");
    await name("Beta");
    await click(button("竖拼", sheet()));
    await t.waitFor(
      () => sheets().find((item) => item.name === "Beta")?.layout.sourceLayout === "vertical",
      "New arrangement not saved",
    );
    t.assert(
      sheets().find((item) => item.name === "Alpha").layout.sourceLayout === "horizontal",
      "Edit changed a sibling draft",
    );
    await click(checkbox("Alpha"));
    t.assert(control("全选拼图草稿").indeterminate, "Missing mixed check state");
    await click(control("删除拼图"));
    await press(document.activeElement, "Escape");
    t.assert(sheets().length === 2, "Escape deleted a draft");
    await click(control("删除拼图"));
    await click(button("确认删除草稿"));
    await t.waitFor(() => sheets().length === 1, "Draft not deleted");
    await click(button("撤销删除", shelf()));
    await t.waitFor(() => sheets().length === 2, "Draft not recoverable");
    await press(stage(), "n", { ctrlKey: true });
    await t.waitFor(() => q(".collage-chooser"), "New composition did not open a separate picker");
    const cards = all(".collage-chooser .grid-cell");
    for (const index of [2, 0, 1]) await click(cards[index]);
    await click(button("使用这 3 张"));
    await t.waitFor(() => sheets().length === 3, "New collection missing");
    await click(control("重命名拼图"));
    await name("Gamma");
    t.assert(
      sheets()
        .at(-1)
        .members.map((m) => m.photo)
        .join() === "2,0,1",
      "Selection order lost",
    );
    await click(q(".contact-custom-grid summary"));
    const grid = q('select[aria-label="常用拼图布局"]');
    const changeSelect = (node, value) => {
      node.value = value;
      node.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const twoAcross = [...grid.options].find((o) => o.textContent.includes("2 列 × 1 行"));
    changeSelect(grid, twoAcross.value);
    await t.frame();
    t.assert(JSON.stringify(stored().checkedPaths) === selected, "Stashing rewrote global checks");
    t.assert(exports.length === 0 && previews.length === 0, "Stash generated an export or HD proof");
    await close();
    await click(q("#tab-frame"));
    await click(control("使用炭黑相框"));
    await t.waitFor(
      () => stored().documentsByPath[paths[0]].frame.color === "#202020",
      "Change to original did not commit",
    );
    records.forEach((photo) => (photo.id = "new-" + photo.id));
    await restart();
    await open();
    t.assert(
      sheets().length === 3 && q(".draft-title").textContent.includes("Gamma"),
      "Restart did not restore active draft",
    );
    await click(control("编辑拼图 Alpha"));
    await click(button("高清预览此页", sheet()));
    await t.waitFor(
      () => previews.length && q(".contact-sheet-preview img"),
      "HD preview of restored draft missing",
    );
    const page = previews.at(-1).items[0];
    t.assert(
      page.contactSheet.layout.sourceLayout === "horizontal" && page.contactSheet.layout.cells.length === 4,
      "Wrong geometry after refresh",
    );
    t.assert(page.contactSheet.items[0].document.frame.color === "#202020", "Later frame edit not reflected");
    t.assert(page.document.layers[0].customValue === "Journal", "Page watermark lost");
    document.activeElement?.blur();
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    await t.frame();
    t.assert(
      sheet() && !q(".contact-sheet-preview img"),
      "Escape from an unfocused proof dismissed the entire editor",
    );
    await click(checkbox("Alpha"));
    await click(checkbox("Gamma"));
    t.assert(button("仅导出当前", sheet()), "Ambiguous scope with checked drafts");
    await click(q(".draft-shelf footer button"));
    await t.waitFor(() => q(".draft-delivery"), "Missing summary");
    const deliver = () => q(".draft-delivery");
    const report = deliver().textContent;
    t.assert(
      report.includes("2 份草稿") &&
        report.includes("Alpha") &&
        report.includes("Gamma") &&
        !report.includes("Beta"),
      "Wrong export selection",
    );
    t.assert(report.includes("3 张成品"), "Multi-page draft was counted once");
    await click(q(".draft-names summary"));
    const names = () => q(".draft-names small")?.textContent;
    await t.waitFor(() => names()?.includes("Photo-1-02-Gamma-002.jpg"), "Missing filename on final page");
    t.assert(
      names().startsWith("Photo-2-02-Gamma-001.jpg"),
      "First delivery stem did not follow manual order",
    );
    const format = q('select[aria-label="统一导出格式"]');
    changeSelect(format, "png");
    await t.frame();
    t.assert(names().includes("Photo-1-02-Gamma-002.png"), "Output names not updated with format");
    changeSelect(format, "jpeg");
    await t.frame();
    const execute = () => deliver().querySelector("footer .primary");
    assertFit(execute());
    await click(execute());
    await t.waitFor(
      () => deliver()?.textContent.includes("第二份预检失败"),
      "Preflight failure not surfaced",
    );
    t.assert(exports.length === 0 && preflights.length === 2, "Started writing before all preflights passed");
    failed = false;
    await click(execute());
    await t.waitFor(() => q(".result-dialog") && exports.length === 2, "Could not deliver selected drafts");
    t.assert(
      exports[1].items.length === 2 && exports[1].items[1].outputSuffix === "-02-Gamma-002",
      "Summary and actual pages diverged",
    );
    t.assert(
      exports[0].items[0].outputSuffix.includes("Alpha") &&
        exports[1].items[0].outputSuffix.includes("Gamma"),
      "Missing distinct delivery names",
    );
    t.assert(
      exports[0].items[0].contactSheet.items[0].document.frame.color === "#202020",
      "Stale source in batch",
    );
    t.assert(
      exports.every((job) => job.settings.metadata === "none" && !job.settings.includeGps),
      "Private metadata copied",
    );
    t.assert(
      JSON.stringify(stored().checkedPaths) === selected && sheets().length === 3,
      "Export consumed drafts or changed filmstrip selection",
    );
    return {
      persisted: 3,
      liveEdits: true,
      undoRemoval: true,
      independent: true,
      order: true,
      noEarlyWrites: true,
      delivered: 2,
      preflights: preflights.length,
    };
  } finally {
    cleanup();
  }
})();
