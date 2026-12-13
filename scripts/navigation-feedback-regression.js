(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { studioFixture } = await import("/scripts/studio-test-utils.js");
  const { q, all, click, press, button, stored, cleanup } = await studioFixture(28);
  const trigger = (label) => q('[aria-label="' + label + '"]');
  const paper = () => q(".design-canvas");
  const viewport = () => q(".grid-viewport");
  const focus = () => q(".grid-cell[aria-current=true]")?.getAttribute("aria-label");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const animate = Element.prototype.animate;
  const frames = [];
  Element.prototype.animate = function (keyframes, opts) {
    if (this.matches(".grid-cursor,.strip-cursor,.draft-cursor"))
      frames.push({ target: this.className, move: !!keyframes[0].transform });
    return animate.call(this, keyframes, opts);
  };
  const delay = (n) => new Promise((resolve) => setTimeout(resolve, n));
  async function mode(label) {
    await click(trigger("界面设置"));
    await click(button("Vim", q(".interface-settings-dialog")));
    await click(button(label, q(".interface-settings-dialog")));
    await click(button("保存界面设置"));
    t.assert(q(".app-shell").dataset.keymap === "vim", "Missing Vim mode");
    await delay(255);
  }
  async function move(node, key, selector) {
    await delay(145);
    frames.length = 0;
    await press(node, key);
    await t.frame();
    const expected = q(".app-shell").dataset.motion;
    if (expected === "off" || reduced) t.assert(!frames.length, selector + " did not respect reduced motion");
    else
      t.assert(
        frames.some((f) => f.target === selector && f.move === (expected === "smooth")),
        selector + " unexpected animation in " + expected + " " + JSON.stringify(frames),
      );
  }
  function tick(input) {
    const css = getComputedStyle(input, "::after");
    const shape = getComputedStyle(input);
    t.assert(
      input.getBoundingClientRect().width >= 14 &&
        shape.borderRadius &&
        (css.maskImage || css.webkitMaskImage)?.includes("svg"),
      "Invalid checkbox glyph " + input.outerHTML.slice(0, 92),
    );
  }
  try {
    for (const modeName of ["流畅", "轻量", "关闭"]) {
      await mode(modeName);
      const initial = JSON.stringify(stored().checkedPaths);
      await press(paper(), "b");
      await t.waitFor(viewport, "Vim b did not enter overview");
      await press(viewport(), "Home");
      await delay(230);
      const first = focus();
      await move(viewport(), "j", "grid-cursor");
      t.assert(
        focus() !== first && document.activeElement === viewport(),
        "j did not navigate or lost focus",
      );
      await move(viewport(), "k", "grid-cursor");
      t.assert(focus() === first, "k did not return to previous row");
      await move(viewport(), "l", "grid-cursor");
      await move(viewport(), "h", "grid-cursor");
      t.assert(initial === JSON.stringify(stored().checkedPaths), "Motion changed the photo checks");
      tick(q(".grid-check .check-control"));
      await press(viewport(), "End");
      await t.waitFor(() => focus() === "Photo-27.jpg", "End stopped at an offscreen virtual row");
      await press(viewport(), "Home");
      await press(viewport(), "d");
      await t.waitFor(paper, "D missed detail");
      await move(paper(), "]", "strip-cursor");
      await press(paper(), "[");
      tick(q(".photo-check-button .check-control"));
      await press(paper(), "c");
      await t.waitFor(() => q(".contact-sheet-dialog"), "Vim c did not open collage");
      await click(button("选择照片", q(".contact-sheet-dialog")));
      await delay(230);
      await move(viewport(), "j", "grid-cursor");
      await press(viewport(), "Escape");
      await click(trigger("关闭拼图窗口"));
      await click(trigger("导出照片"));
      await click(q(".export-compression summary"));
      const size = trigger("限制 JPEG 文件大小");
      tick(size);
      const previous = size.checked;
      await click(size);
      t.assert(size.checked !== previous, "JPEG checkbox failed");
      await click(size);
      await click(q("[data-export-close]"));
    }
    return { modes: 3, grid: true, strip: true, chooser: true, checks: true, reduced };
  } finally {
    Element.prototype.animate = animate;
    cleanup();
  }
})();
