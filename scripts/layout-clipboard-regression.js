(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { studioFixture } = await import("/scripts/studio-test-utils.js");
  const { host, q, all, button, stored, click, press, paths, cleanup } = await studioFixture();
  const control = (label) => q('[aria-label="' + label + '"]');
  const canvas = () => q(".editor-panel .design-canvas");
  const menu = () => q(".layout-menu");
  const preview = () => q(".result-preview-canvas");
  const rows = () => all(".photo-open-button");
  const active = () => stored().activePath;
  const doc = (i) => stored().documentsByPath[paths[i]];
  const layout = (i) => JSON.stringify(doc(i));
  const chord = { ctrlKey: true, shiftKey: true };
  async function context(target) {
    const event = new MouseEvent("contextmenu", {
      view: window,
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: innerWidth - 1,
      clientY: innerHeight - 1,
    });
    target.dispatchEvent(event);
    await t.waitFor(
      () => menu() && menu().contains(document.activeElement),
      "Context menu did not own focus",
    );
    t.assert(event.defaultPrevented, "Native context menu not prevented");
    const box = menu().getBoundingClientRect();
    t.assert(
      box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight && box.top >= 0,
      "Menu escaped viewport",
    );
  }
  try {
    const checked = JSON.stringify(stored().checkedPaths),
      originalTarget = layout(1),
      other = layout(3);
    await click(q(".current-photo-menu"));
    t.assert(control("粘贴排版").disabled, "Paste is enabled before copying");
    await press(document.activeElement, "Escape");
    t.assert(
      !menu() && document.activeElement === q(".current-photo-menu"),
      "Menu did not restore its opener",
    );
    await click(q("#tab-frame"));
    await click(control("使用炭黑相框"));
    await t.waitFor(() => doc(0).frame.color === "#202020", "Could not set source color");
    const lowInk = layout(0);
    await click(q(".frame-ink button"));
    await t.waitFor(() => layout(0) !== lowInk && !q(".frame-ink"), "Ink action did not improve marks");
    t.assert(
      doc(0).frame.color === "#202020" && layout(1) === originalTarget,
      "Contrast action changed frame or another photo",
    );
    await press(canvas(), "z", { ctrlKey: true });
    await t.waitFor(() => layout(0) === lowInk && q(".frame-ink"), "Ink action did not undo as one step");
    await press(canvas(), "C", chord);
    await t.waitFor(() => q(".status-bar").textContent.includes("已复制"), "Keyboard copy did not confirm");
    await click(control("使用中灰相框"));
    await t.waitFor(() => doc(0).frame.color === "#808080", "Source did not remain editable");
    const changedSource = layout(0);
    await context(rows()[1]);
    t.assert(
      menu().querySelector("strong").textContent === "Photo-1.jpg" &&
        menu().querySelector("small").textContent.includes("Photo-0.jpg"),
      "Missing target or source",
    );
    await press(document.activeElement, "End");
    t.assert(document.activeElement === control("粘贴排版"), "Menu navigation missed last action");
    await click(control("粘贴排版"));
    await t.waitFor(() => doc(1).frame.color === "#202020", "Pasted a live source instead of a snapshot");
    t.assert(
      active() === paths[0] && layout(0) === changedSource && layout(3) === other,
      "Secondary paste moved or changed the editor",
    );
    t.assert(JSON.stringify(stored().checkedPaths) === checked, "Pasting changed checked photos");
    await press(rows()[1], "F10", { shiftKey: true });
    t.assert(
      menu() && menu().querySelector("strong").textContent === "Photo-1.jpg",
      "Shift F10 did not respect focused row",
    );
    await press(document.activeElement, "V", chord);
    t.assert(q(".status-bar").textContent.includes("已相同"), "Duplicate paste was recorded");
    await press(canvas(), "z", { ctrlKey: true });
    await t.waitFor(() => layout(1) === originalTarget, "Paste could not be undone in one step");
    t.assert(q(".status-bar").textContent.includes("Photo-1.jpg"), "Undo does not identify its target");
    await press(canvas(), "Z", chord);
    await t.waitFor(() => doc(1).frame.color === "#202020", "Pasting is not redoable");
    await context(rows()[2]);
    await click(button("预览成品", menu()));
    await t.waitFor(
      () => preview()?.getAttribute("aria-label").includes("Photo-2.jpg"),
      "Preview ignored menu subject",
    );
    await press(preview(), "V", chord);
    await press(preview(), "Escape");
    await t.waitFor(() => !preview(), "Esc did not dismiss preview");
    t.assert(active() === paths[0] && doc(2).frame.color !== "#202020", "Preview shortcut leaked to editor");
    await press(canvas(), "p");
    await t.waitFor(() => preview(), "P failed to enter review");
    await press(preview(), "PageDown");
    await t.waitFor(
      () => q(".review-edit") && preview().getAttribute("aria-label").includes("Photo-1.jpg"),
      "Review did not expose edit here",
    );
    await press(preview(), "Enter");
    await t.waitFor(
      () => !preview() && active() === paths[1] && document.activeElement === canvas(),
      "Enter did not focus the reviewed photo",
    );
    await press(canvas(), "]");
    await t.waitFor(() => active() === paths[2], "No metadata photo missing");
    await click(q("#tab-watermark"));
    await click(q(".layer-main"));
    await click(q(".layer-lock-action"));
    await t.waitFor(() => doc(2).layers.some((layer) => layer.locked), "Lock was not set");
    const protectedBefore = layout(2);
    await press(canvas(), "V", chord);
    await t.waitFor(() => q("#paste-confirm-title"), "Locked layers silently overwritten");
    t.assert(
      document.activeElement?.textContent.trim() === "取消",
      "Destructive confirmation had unsafe default",
    );
    await press(document.activeElement, "Escape");
    t.assert(
      !q("#paste-confirm-title") && layout(2) === protectedBefore,
      "Escape in confirmation changed target",
    );
    await press(canvas(), "V", chord);
    await click(button("替换排版"));
    await t.waitFor(() => doc(2).frame.color === "#202020", "Confirmed paste missed locked target");
    t.assert(
      !doc(2).layers.some((layer) => layer.locked) && layout(0) === changedSource,
      "Paste mutated snapshot/source",
    );
    await press(canvas(), "z", { ctrlKey: true });
    await t.waitFor(() => layout(2) === protectedBefore, "Undo did not restore all locks");
    await press(canvas(), "g");
    await t.waitFor(() => q(".grid-cell"), "Grid missing");
    const last = all(".grid-cell").at(-1);
    await context(last);
    await click(button("预览成品", menu()));
    await t.waitFor(
      () => preview()?.getAttribute("aria-label").includes("Photo-3.jpg"),
      "Grid context used wrong photo",
    );
    await click(q(".review-edit"));
    await t.waitFor(
      () => active() === paths[3] && !q(".is-browsing") && !preview(),
      "Could not step from grid through preview into detail",
    );
    const field = control("缩放比例");
    const nativePaste = new KeyboardEvent("keydown", { key: "V", ...chord, bubbles: true, cancelable: true });
    field.dispatchEvent(nativePaste);
    await t.frame();
    t.assert(!nativePaste.defaultPrevented && layout(3) === other, "Paste stole numeric input");
    await t.browseTemplates(host);
    const different = q(".template-card:not(.active)");
    await press(different, "Enter", { shiftKey: true });
    await t.waitFor(
      () => q("#panel-frame") && stored().templateIdsByPath[paths[3]] !== "solid-white",
      "Shift+Enter did not apply and open frame",
    );
    await press(canvas(), "z", { ctrlKey: true });
    await t.waitFor(() => layout(3) === other, "Template shortcut required multiple undos");
    t.assert(checked === JSON.stringify(stored().checkedPaths), "Review or copy changed the delivery scope");
    return {
      inkUndo: true,
      immutableSnapshot: true,
      menuTarget: true,
      protectedPaste: true,
      history: true,
      reviewEntry: true,
      gridToEdit: true,
      nativeInput: true,
      quickTemplate: true,
    };
  } finally {
    cleanup();
  }
})();
