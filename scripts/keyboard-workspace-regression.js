(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { studioFixture } = await import("/scripts/studio-test-utils.js");
  const { q, button, stored, press, click, paths, cleanup } = await studioFixture();
  const canvas = () => q(".design-canvas");
  const control = (label) => q('[aria-label="' + label + '"]');
  const active = () => stored().activePath;
  const mode = () => q(".app-shell").dataset.keymap;
  try {
    const original = JSON.stringify(stored().documentsByPath);
    t.assert(mode() === "standard", "Old preferences did not open the standard map");
    await press(canvas(), "i");
    const info = q(".shot-details");
    for (const label of [
      "焦距",
      "光圈",
      "快门",
      "ISO",
      "曝光补偿",
      "等效焦距",
      "35mm",
      "f/2.8",
      "1/500s",
      "200",
      "-0.67 EV",
      "52mm",
    ]) {
      t.assert(
        info.querySelector(".shot-primary").textContent.includes(label),
        "Missing highlighted field " + label,
      );
    }
    await click(q(".raw-exif summary"));
    const input = control("查找 EXIF 字段");
    t.change(input, "曝光补偿");
    await t.frame();
    t.assert(
      q(".raw-exif dd").textContent === "-0.6666667 EV" && !q(".raw-exif").textContent.includes("LensModel"),
      "Raw EXIF search or data changed",
    );
    await press(input, "g");
    t.assert(!q(".grid-viewport"), "Metadata search entered the grid");
    await press(canvas(), "g");
    await t.waitFor(() => q(".grid-viewport"), "Standard G failed");
    await press(q(".grid-viewport"), "d");
    await press(canvas(), "k", { ctrlKey: true });
    const palette = () => q(".command-input input");
    await t.waitFor(() => document.activeElement === palette(), "Command search not focused");
    t.change(palette(), "set");
    await t.frame();
    await press(palette(), "Enter", { isComposing: true });
    t.assert(!!palette(), "IME submission executed a command");
    await press(palette(), "Enter");
    await t.waitFor(() => q(".interface-settings-dialog"), "Command failed to open settings");
    await click(button("Vim", q(".interface-settings-dialog")));
    await click(button("保存界面设置"));
    t.assert(
      mode() === "vim" && JSON.parse(localStorage.getItem("yingkuang-ui-preferences-v1")).keymap === "vim",
      "Vim preference was not persisted",
    );
    await press(canvas(), "?", { shiftKey: true });
    const helpTopic = () => q(".keyboard-help [role=tab][aria-selected=true]");
    const helpList = q(".keyboard-help [role=tabpanel]");
    helpTopic().focus();
    await press(helpTopic(), "j");
    t.assert(
      helpTopic().textContent.includes("Vim") && helpList.textContent.includes("gg / G"),
      "Vim shortcut navigation did not select the normal-mode section",
    );
    await press(helpTopic(), "k");
    t.assert(
      helpTopic().textContent === "全部操作" && helpList.scrollWidth <= helpList.clientWidth + 1,
      "Vim help did not return to all shortcuts or overflowed the results pane",
    );
    await press(helpTopic(), "f", { metaKey: true });
    const helpQuery = control("搜索快捷键或操作");
    t.change(helpQuery, "裁切");
    await t.frame();
    t.assert(helpList.querySelector("h3")?.textContent === "裁切与旋转", "Matching tool not first");
    await press(helpQuery, "Escape");
    await press(helpQuery, "Escape");
    t.assert(!q(".keyboard-help") && active() === paths[0], "Help navigation changed the current photo");
    await press(canvas(), "b");
    await t.waitFor(() => q(".grid-viewport"), "Vim b did not open grid");
    const grid = q(".grid-viewport");
    await press(grid, "l");
    await t.waitFor(() => active() === paths[1], "Vim l did not advance");
    await press(grid, "v");
    await t.waitFor(
      () => !stored().checkedPaths.includes(paths[1]),
      "v did not toggle only the current photo",
    );
    await press(grid, "G", { shiftKey: true });
    await t.waitFor(() => active() === paths[3], "G failed");
    await press(grid, "g");
    await press(grid, "g");
    await t.waitFor(() => active() === paths[0], "gg failed");
    await press(grid, "/");
    const search = q(".grid-search input");
    t.assert(document.activeElement === search, "Vim / did not focus photo search");
    await press(search, "j");
    await press(search, "v");
    t.assert(active() === paths[0] && stored().checkedPaths.length === 3, "Vim leaked into the search field");
    await press(search, "Escape");
    await press(grid, "d");
    await t.waitFor(() => canvas() && !q(".grid-viewport"), "Vim d did not enter editor");
    await press(canvas(), "e", { isComposing: true });
    t.assert(!q(".export-dialog"), "Composing started export");
    await press(canvas(), "t");
    await t.waitFor(
      () => document.activeElement.matches(".template-card.active"),
      "Template command missed the current template",
    );
    t.assert(
      !q(".template-footer") && q(".template-options").getClientRects().length === 0,
      "Permanent template settings still visible",
    );
    const previous = document.activeElement;
    await press(previous, "h");
    t.assert(previous !== document.activeElement, "Template navigation did not move");
    await click(q(".template-menu summary"));
    t.assert(
      q(".template-options").getClientRects().length && control("新照片使用模板"),
      "Template options unreachable",
    );
    await press(q(".template-menu summary"), "Escape");
    t.assert(!q(".template-menu").open, "Template menu cannot be dismissed");
    await press(canvas(), "r");
    await t.waitFor(
      () => document.activeElement === control("左右基础留白"),
      "Frame shortcut missed the first slider",
    );
    await click(control("同步调节留白"));
    const x = control("左右基础留白");
    const base = Number(x.value);
    await press(x, "l");
    await t.waitFor(() => Number(x.value) > base, "Vim h/l did not edit a slider");
    t.assert(control("上下基础留白").value === x.value, "Linked spacing did not adjust both axes");
    await press(x, "j");
    t.assert(document.activeElement === control("上下基础留白"), "Vim j did not change sliders");
    await press(document.activeElement, "u");
    await t.waitFor(() => Number(x.value) === base, "Vim u did not undo linked margins");
    await press(x, "r", { ctrlKey: true });
    await t.waitFor(() => Number(x.value) > base, "Vim Ctrl+R did not redo");
    await press(x, "u");
    await press(canvas(), "w");
    await t.waitFor(() => document.activeElement.matches(".layer-main"), "w missed layer focus");
    const row = document.activeElement;
    await press(row, "j");
    t.assert(
      document.activeElement !== row && document.activeElement.matches(".layer-main"),
      "j missed the next layer",
    );
    await press(document.activeElement, "j");
    await press(document.activeElement, "i");
    await t.waitFor(
      () => document.activeElement === control("当前照片显示值"),
      "i did not enter field editing",
    );
    const value = document.activeElement;
    for (const key of ["p", "u", "G", "l", "a", ":", "c"]) await press(value, key);
    t.assert(
      !q(".result-preview-dialog, .command-palette, .contact-sheet-dialog") && active() === paths[0],
      "Text entry triggered normal-mode keys",
    );
    await press(value, "Escape");
    await t.waitFor(() => document.activeElement === canvas(), "Escape did not restore canvas");
    await press(canvas(), "p");
    await t.waitFor(() => q(".result-preview-canvas"), "Vim preview missing");
    await press(q(".result-preview-canvas"), "l");
    await t.waitFor(
      () => q(".result-preview-dialog").textContent.includes("Photo-1.jpg"),
      "Vim preview did not advance",
    );
    await press(q(".result-preview-canvas"), "Escape");
    await t.waitFor(() => !q(".result-preview-dialog"), "Preview not dismissed");
    t.assert(
      JSON.stringify(stored().documentsByPath) === original,
      "Read-only navigation or roundtrip caused document drift",
    );
    await press(canvas(), ":", { shiftKey: true });
    await t.waitFor(() => palette(), "Vim command prompt missing");
    t.change(palette(), "collage");
    await t.frame();
    await press(palette(), "Enter");
    await t.waitFor(() => q(".contact-sheet-dialog"), "Vim prompt failed to open collage");
    await press(q(".contact-sheet-stage"), "Escape");
    await t.waitFor(() => !q(".contact-sheet-dialog"), "Collage not dismissed");
    return {
      standard: true,
      vim: true,
      commands: true,
      highlightedExif: true,
      rawValuesPreserved: true,
      ime: true,
      selection: true,
      linkedMargins: true,
      undoRedo: true,
      focus: true,
      preview: true,
    };
  } finally {
    cleanup();
  }
})();
