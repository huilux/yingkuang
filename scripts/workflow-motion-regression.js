(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { studioFixture } = await import("/scripts/studio-test-utils.js");
  const { host, q, button, stored, press, click, paths, cleanup } = await studioFixture();
  const shell = q(".app-shell");
  const canvas = () => q(".editor-panel .design-canvas");
  const scene = () => canvas().querySelector(".konva-stage");
  const control = (label) => q('[aria-label="' + label + '"]');
  const saved = () => JSON.parse(localStorage.getItem("yingkuang-ui-preferences-v1"));
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const animation = (element) => getComputedStyle(element).animationName;
  const delayed = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const emit = (node, type, key, options = {}) => {
    const event = new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...options });
    node.dispatchEvent(event);
    return event.defaultPrevented;
  };
  // Observe real Web Animations rather than depending on wall-clock speed in CI.
  const animate = Element.prototype.animate;
  const triggered = [];
  Element.prototype.animate = function (frames, options) {
    const active = animate.call(this, frames, options);
    if (this.matches(".konva-stage") && host.contains(this))
      triggered.push({ node: this, frames, options, active });
    return active;
  };
  async function preference(label, commit = true) {
    const opener = control("界面设置");
    opener.focus();
    await click(opener);
    const dialog = q(".interface-settings-dialog");
    t.assert(dialog && dialog.contains(document.activeElement), "Settings did not take focus immediately");
    t.assert(
      document.activeElement.matches(".theme-choice [aria-pressed=true]"),
      "Theme focus missed selection",
    );
    await click(button(label, dialog));
    const mode = { 关闭: "off", 轻量: "quiet", 流畅: "smooth" }[label];
    t.assert(shell.dataset.motion === mode, "Motion preview not applied");
    if (mode === "off")
      t.assert(
        getComputedStyle(dialog).animationDuration === "0s" &&
          !dialog.getAnimations().length &&
          getComputedStyle(shell, "::after").transitionDuration === "0s",
        "Motion remained active while off",
      );
    if (commit) await click(button("保存界面设置", dialog));
    else await press(document.activeElement, "Escape");
    await t.waitFor(
      () => !q(".interface-settings-dialog") && document.activeElement === opener,
      "Dismissal held focus for animation",
    );
    if (commit) t.assert(saved().motion === mode, "Missing saved motion");
  }
  const view = (ctx) => [ctx.world.x(), ctx.world.y(), ctx.world.scaleX()];
  const snapshot = JSON.stringify(stored().documentsByPath);
  try {
    await t.waitFor(() => canvas().dataset.photoReady === "true", "Editor image not ready");
    t.assert(shell.dataset.motion === "smooth", "Old workspace did not receive motion default");
    await click(q("#tab-template"));
    const tabs = q(".tool-rail .inspector-tabs"),
      marker = tabs.style.getPropertyValue("--indicator-start");
    t.assert(tabs.dataset.indicator === "vertical" && marker, "Missing active tool marker");
    t.assert(
      animation(q(".template-section")) === (reduced ? "none" : "panel-arrive"),
      "Template motion mode incorrect",
    );
    await click(q(".template-view"));
    await click(q("#tab-frame"));
    t.assert(marker !== tabs.style.getPropertyValue("--indicator-start"), "Tab marker stayed at templates");
    t.assert(
      !q("#panel-frame").getAnimations({subtree:true}).some(effect => effect.animationName === "show-tools"),
      "Frame controls replayed individual fades inside the sliding panel",
    );
    await click(control("同步调节留白"));
    const panel = q("#panel-frame");
    panel.scrollTop = panel.scrollHeight;
    await t.frame();
    const position = panel.scrollTop;
    await click(q("#tab-template"));
    t.assert(q(".template-list.template-rows"), "Switch lost the list layout");
    await click(q("#tab-frame"));
    t.assert(control("同步调节留白").getAttribute("aria-pressed") === "true", "Switch lost margin lock");
    t.near(q("#panel-frame").scrollTop, position, "Frame scroll not restored", 1);
    await preference("关闭", false);
    t.assert(shell.dataset.motion === "smooth", "Cancel retained a motion preview");
    const ctx = await t.context(host);
    await press(canvas(), "p");
    await t.waitFor(() => q(".result-preview-canvas")?.dataset.photoReady === "true", "Proof image missing");
    await t.frame();
    const proof = q(".result-preview-canvas");
    t.assert(
      !proof.title &&
        !canvas().title &&
        proof.hasAttribute("aria-describedby") &&
        canvas().hasAttribute("aria-describedby"),
      "Canvas hints must not cover a photo or remove accessible instructions",
    );
    if (!reduced)
      t.assert(
        triggered.some((item) => proof.contains(item.node) && item.frames[0].transform),
        "Editor to proof jumped",
      );
    await press(proof, "Escape");
    await t.waitFor(() => !q(".result-preview-canvas"), "Proof stuck on dismissal");
    if (!reduced)
      t.assert(
        triggered.some((item) => item.node === scene() && item.frames[0].transform),
        "Proof did not return to source",
      );
    await t.frame();
    triggered.length = 0;
    await press(canvas(), "f");
    await t.waitFor(
      () => q(".focus-navigation") && q(".is-focused") && ctx.stage.height() === canvas().clientHeight,
      "Focus mode did not reframe",
    );
    if (!reduced) {
      await t.waitFor(() => triggered.some((item) => item.frames[0].transform), "F did not ease the stage");
      t.assert(triggered.at(-1).options.duration <= 250, "Slow camera animation");
    }
    t.wheel(ctx, { deltaX: 12, deltaY: 8 });
    t.assert(!scene().getAnimations().length, "Wheel did not immediately own camera");
    await press(canvas(), "f");
    await t.frame();
    const overlay = ctx.stage.findOne(".overlay-world");
    let overlayDraws = 0;
    await t.frame();
    overlay.getLayer().on("draw.workflow", () => overlayDraws++);
    // A series of tiny deltas is identical to one wheel gesture. Before the
    // next slider interaction both its displayed value and camera must agree.
    for (const steps of [1, 100, 1, 100]) {
      await t.zoom(ctx, 185);
      const initial = ctx.world.scaleX();
      for (let i = 0; i < steps; i++) t.wheel(ctx, { ctrlKey: true, deltaY: 20 / steps });
      const expected = Math.exp(-0.03);
      t.near(ctx.world.scaleX(), initial * expected, "Camera lost a wheel delta", 0.00001);
      await t.frame();
      t.near(Number(ctx.slider.value), 185 * expected, "Zoom readout lagged behind camera", 0.0001);
      t.assert(
        Number(control("缩放比例").value) === Math.round(185 * expected),
        "Visible zoom number lagged behind the slider",
      );
    }
    overlay.getLayer().off(".workflow");
    t.assert(!overlayDraws, "Zoom redrew the empty selection layer");
    await t.zoom(ctx, 185);
    t.wheel(ctx, { deltaX: 24, deltaY: 15 });
    await t.frame();
    const remembered = view(ctx);
    await click(q("#tab-watermark"));
    const firstVisible = ctx.world.findOne(".watermark-layer").id();
    await click(q(`[data-layer-id="${CSS.escape(firstVisible)}"] .layer-main`));
    const arrivals = q(".selected-layer-panel").getAnimations({ subtree: true })
      .filter(effect => effect.animationName === "lift-tools");
    t.assert(arrivals.length <= 1, "Layer properties moved twice during the same transition");
    await t.waitFor(() => overlay.findOne(".selection-box"), "First selection after zoom was missing");
    for (const key of ["scaleX", "x", "y"])
      t.near(overlay[key](), ctx.world[key](), "Selection overlay lost " + key, 0.0001);
    const count = triggered.length;
    t.wheel(ctx, { deltaY: 0, ctrlKey: true });
    t.assert(count === triggered.length, "Wheel started an animated camera");
    canvas().focus();
    t.assert(emit(canvas(), "keydown", "\\", { code: "Backslash" }), "Original hold was not handled");
    await t.waitFor(() => q(".original-hold canvas")?.width > 0, "Missing hold-original drawing");
    t.assert(q(".peek-original").getAttribute("aria-pressed") === "true", "Original hold state missing");
    t.wheel(ctx, { deltaY: 30, ctrlKey: true });
    emit(canvas(), "keydown", "]");
    emit(canvas(), "keyup", "\\", { code: "Backslash" });
    await t.frame();
    t.assert(
      !q(".original-hold") && JSON.stringify(view(ctx)) === JSON.stringify(remembered),
      "Original hold moved the camera or selection",
    );
    t.assert(overlay.findOne(".selection-box"), "Hold-original cleared the selection");
    const field = control("缩放比例");
    t.assert(
      !emit(field, "keydown", "\\") && !emit(canvas(), "keydown", "\\", { isComposing: true }),
      "Original hold stole native input",
    );
    emit(canvas(), "keydown", "\\");
    await t.frame();
    window.dispatchEvent(new Event("blur"));
    await t.frame();
    t.assert(!q(".original-hold"), "Window blur left original visible");
    const old = canvas();
    await delayed(230);
    triggered.length = 0;
    await press(canvas(), "]");
    await t.waitFor(
      () => old !== canvas() && canvas().dataset.photoReady === "true" && stored().activePath === paths[1],
      "Next photo not ready",
    );
    if (!reduced)
      t.assert(
        triggered.some((x) => x.frames[0].opacity > 0 && x.node === scene()),
        "No arrival on discrete photo switch",
      );
    await press(canvas(), "[");
    await t.waitFor(() => stored().activePath === paths[0], "Did not return to first photo");
    const back = await t.context(host);
    view(back).forEach((v, i) => t.near(v, remembered[i], "Per-photo camera lost at " + i, 0.001));
    await preference("轻量");
    await click(q("#tab-template"));
    t.assert(
      getComputedStyle(shell).getPropertyValue("--surface-x").trim() === "0px",
      "Light motion retained slide distance",
    );
    t.assert(
      animation(q(".template-section")) === (reduced ? "none" : "panel-arrive"),
      "Quiet motion was not applied",
    );
    triggered.length = 0;
    await press(canvas(), "f");
    await t.frame();
    t.assert(!triggered.some((x) => x.frames[0].transform), "Quiet mode still zoomed");
    await click(control("下一张照片"));
    await t.waitFor(() => stored().activePath === paths[1], "Focused navigation did not advance");
    await click(q(".focus-navigation [aria-pressed]"));
    await t.waitFor(
      () => !stored().checkedPaths.includes(paths[1]),
      "Focused check did not target the current photo",
    );
    await click(control("上一张照片"));
    await t.waitFor(() => stored().activePath === paths[0], "Focused navigation did not return");
    await press(canvas(), "f");
    await preference("关闭");
    triggered.length = 0;
    await click(q("#tab-frame"));
    await press(canvas(), "0");
    await press(canvas(), "]");
    await t.waitFor(
      () => stored().activePath === paths[1] && canvas().dataset.photoReady === "true",
      "Missing final image",
    );
    const endPanel = q("#panel-frame");
    t.assert(
      getComputedStyle(endPanel).animationDuration === "0s" &&
        !endPanel.getAnimations().length &&
        !triggered.length,
      "An animation ran while disabled",
    );
    t.assert(
      snapshot === JSON.stringify(stored().documentsByPath),
      "Motion, camera or layout altered a print",
    );
    return {
      reduced,
      matchedProof: true,
      exactZoomReadout: true,
      emptyOverlayDraws: overlayDraws,
      livePreference: true,
      interruptibleCamera: true,
      originalPeek: true,
      perPhotoPosition: true,
      returnToTool: true,
      focusedStepping: true,
    };
  } finally {
    Element.prototype.animate = animate;
    cleanup();
  }
})();
