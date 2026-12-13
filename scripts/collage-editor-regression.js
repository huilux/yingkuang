(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { studioFixture } = await import("/scripts/studio-test-utils.js");
  const { q, all, button, click, press, paths, previews, exports, stored, cleanup } = await studioFixture();
  const sheet = () => q(".contact-sheet-dialog");
  const stage = () => q(".contact-sheet-stage");
  const control = (label) => q('[aria-label="' + label + '"]');
  const count = () => all(".collage-slot").length;
  const mark = () => q(".collage-print-mark");
  const text = () => control("整图水印文字");
  const run = async () => {
    await press(q(".design-canvas"), "m", { ctrlKey: true });
    await t.waitFor(() => sheet() && count() && q(".collage-slot image"), "Missing interactive collage");
  };
  const order = () => previews[previews.length - 1].items[0].contactSheet;
  function setText(value) {
    text().focus();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(text(), value);
    text().dispatchEvent(new Event("input", { bubbles: true }));
  }
  // Synthetic pointer events do not create a platform capture owner.
  // The actual capture/escape path is exercised in desktop smoke tests.
  async function drag(target, dx, dy, cancel = false) {
    const paper = q(".contact-sheet-paper"),
      rect = target.getBoundingClientRect();
    const x = rect.x + rect.width / 2,
      y = rect.y + rect.height / 2;
    const capture = paper.setPointerCapture;
    paper.setPointerCapture = () => {};
    const send = (node, type, left, top) =>
      node.dispatchEvent(
        new PointerEvent(type, {
          clientX: left,
          clientY: top,
          pointerId: 12,
          isPrimary: true,
          bubbles: true,
          cancelable: true,
          button: 0,
          buttons: type === "pointerup" ? 0 : 1,
        }),
      );
    try {
      send(target, "pointerdown", x, y);
      await t.frame();
      send(paper, "pointermove", x + dx, y + dy);
      await t.frame();
      if (cancel) await press(stage(), "Escape");
      send(paper, "pointerup", x + dx, y + dy);
      await t.frame();
    } finally {
      paper.setPointerCapture = capture;
    }
  }
  try {
    const docs = JSON.stringify(stored().documentsByPath),
      checked = JSON.stringify(stored().checkedPaths);
    await run();
    await click(button("选择照片", sheet()));
    const picker = q(".collage-chooser");
    t.assert(picker && sheet().closest("[inert]"), "Picker did not isolate the collage");
    await click(button("清空选择", picker));
    for (const i of [1, 0, 3]) await click(all(".collage-chooser .grid-cell")[i]);
    await click(button("使用这 3 张", picker));
    await t.waitFor(
      () => count() === 3 && !q(".collage-chooser"),
      "Grid selection did not return three photos",
    );
    const photoMode = q('select[aria-label="拼图照片样式"]');
    photoMode.value = "photo";
    photoMode.dispatchEvent(new Event("change", { bubbles:true }));
    await t.frame();
    await click(button("主图左", sheet()));
    t.change(control("主图占比"), 60);
    await t.frame();
    await click(q("#contact-tab-photo"));
    t.assert(q(".collage-target").textContent.includes("Photo-1"), "Photo order lost");
    t.change(control("格内缩放"), 175);
    await t.frame();
    await t.waitFor(() => q('[data-slot="0"] image'), "No interactive image");
    const first = () => q('[data-slot="0"] image');
    const originalY = first().getAttribute("y");
    await drag(q('[data-slot="0"] > rect'), 0, 25, true);
    t.assert(
      first().getAttribute("y") === originalY,
      "Escape during drag changed the image or closed the collage",
    );
    await drag(q('[data-slot="0"] > rect'), 0, 25);
    t.assert(Number(first().getAttribute("y")) > Number(originalY), "Pointer did not reposition the photo");
    await press(stage(), "ArrowRight", { altKey: true });
    await t.waitFor(() => q(".collage-target").textContent.includes("第 2 张"), "Keyboard swap failed");
    await click(q("#contact-tab-marks"));
    t.assert(text() && !mark(), "A blank watermark appeared on the artwork");
    setText("Watermark G J K H");
    await t.waitFor(() => q(".collage-print-mark image"), "No overlay rendered");
    t.assert(document.activeElement === text(), "First letter dropped the caret");
    await press(text(), "Escape");
    await drag(q(".collage-print-mark rect"), 18, -27);
    t.assert(mark().getAttribute("transform").includes("translate"), "No mark transform");
    const transform = mark().getAttribute("transform");
    await press(stage(), "z", { ctrlKey: true });
    t.assert(
      mark() && mark().getAttribute("transform") !== transform,
      "Undo did not reverse the watermark drag in one step",
    );
    await press(stage(), "z", { ctrlKey: true, shiftKey: true });
    t.assert(mark().getAttribute("transform") === transform, "Redo lost mark position");
    await click(button("高清预览此页", sheet()));
    await t.waitFor(() => q(".contact-sheet-preview img") && previews.length, "Native preview missing");
    const page = order();
    t.assert(
      page.items.map((item) => item.path).join("|") === [paths[0], paths[1], paths[3]].join("|"),
      "Native order differs from arranged order",
    );
    t.assert(
      page.layout.cells[1].zoom === 1.75 && page.layout.cells[1].y < 0.5,
      "Reordering lost the photo's crop",
    );
    t.assert(
      page.layout.cells[0].width === 1350 && page.layout.overlay,
      "Native template geometry or page marks missing",
    );
    t.assert(
      page.items.every((item) => !item.document.layers.length),
      "Page text was copied to cells",
    );
    const stamp = previews[0].items[0].document.layers[0];
    t.assert(
      stamp.x > 0.5 && stamp.y < 0.88 && stamp.customValue === "Watermark G J K H",
      "Mark contents/position not frozen",
    );
    await click(control("关闭拼图窗口"));
    await t.waitFor(() => !sheet(), "Could not leave collage");
    t.assert(
      JSON.stringify(stored().checkedPaths) === checked && JSON.stringify(stored().documentsByPath) === docs,
      "Collage writes into original edits",
    );
    await click(q(".photo-check-button"));
    await run();
    t.assert(button("继续上次拼图", sheet()) && !mark(), "Main selection quietly reused a different batch");
    await click(button("继续上次拼图", sheet()));
    await t.waitFor(() => mark() && count() === 3, "Could not resume previous composition");
    await click(button("预检并导出拼图", sheet()));
    await t.waitFor(() => exports.length && q(".result-dialog"), "Export failed");
    t.assert(
      JSON.stringify(exports[0].items) === JSON.stringify(previews[0].items),
      "Native print and final jobs disagree",
    );
    t.assert(
      !exports[0].settings.includeGps && exports[0].settings.metadata === "none",
      "Composite inherited private metadata",
    );
    t.assert(JSON.stringify(stored().documentsByPath) === docs, "Export changed authored documents");
    return {
      selection: true,
      layout: true,
      pan: true,
      escape: true,
      reorder: true,
      overlay: true,
      undoRedo: true,
      temporaryResume: true,
      proofMatchesOutput: true,
    };
  } finally {
    cleanup();
  }
})();
