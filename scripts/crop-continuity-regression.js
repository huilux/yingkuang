(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { studioFixture } = await import("/scripts/studio-test-utils.js");
  const { q, click, press, stored, cleanup, paths, button } = await studioFixture(3);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const find = (title) => q('[aria-label="' + title + '"]');
  const viewport = () => q(".crop-viewport");
  const value = (label) => Number(find(label).value);
  const crop = () => ["选区宽度", "选区高度", "左侧位置", "顶部位置", "水平校正角度"].map(value).join();
  const send = (target, type, x, y) => {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        isPrimary: true,
        pointerType: "mouse",
        pointerId: 44,
        button: 0,
        buttons: type === "pointerup" ? 0 : 1,
        clientX: x,
        clientY: y,
      }),
    );
  };
  try {
    const previous = JSON.stringify(stored().cropsByPath);
    await click(find("裁切与旋转"));
    await t.waitFor(() => viewport() && q(".crop-photo-surface canvas").width > 0, "No crop surface");
    const start = crop();
    t.assert(find("撤销裁切调整").disabled, "Dialog opened with a spurious undo step");
    const plane = q(".crop-plane");
    const animate = plane.animate;
    let turn;
    // Hold the real animation halfway through the turn. On software-rendered
    // WebKit, two paint callbacks can outlast the entire transition.
    plane.animate = function (frames, options) {
      turn = animate.call(this, frames, options);
      turn.pause();
      turn.currentTime = turn.effect.getTiming().duration / 2;
      return turn;
    };
    try {
      await click(find("向右旋转90度"));
    } finally {
      delete plane.animate;
    }
    t.assert(value("选区宽度") === 1280 && value("选区高度") === 1920, "Quarter turn did not swap bounds");
    t.assert(
      reduced ? !turn && !plane.getAnimations().length : turn?.currentTime > 0 && plane.getAnimations().includes(turn),
      "Quarter turn preference was ignored",
    );
    await press(viewport(), "z", { ctrlKey: true });
    t.assert(
      crop() === start && !plane.getAnimations().length && (!turn || turn.playState === "idle"),
      "Undo did not interrupt a turn",
    );
    await click(find("重做裁切调整"));
    t.assert(value("选区宽度") === 1280, "Local redo lost the rotated selection");
    await press(viewport(), "z", { ctrlKey: true });
    const preset = q('select[aria-label="裁切比例"]');
    preset.value = "1";
    preset.dispatchEvent(new Event("change", { bubbles: true }));
    await t.frame();
    const square = crop();
    t.assert(value("选区宽度") === value("选区高度"), "Square ratio not applied");
    const node = viewport();
    node.setPointerCapture = () => {};
    const target = q(".crop-selection");
    const area = target.getBoundingClientRect();
    const x = area.x + area.width / 2,
      y = area.y + area.height / 2;
    for (const cancel of ["Escape", "pointercancel", "lostpointercapture", "blur"]) {
      send(target, "pointerdown", x, y);
      send(node, "pointermove", x + 42, y);
      await t.frame();
      t.assert(crop() !== square, "A direct drag failed to move the crop");
      if (cancel === "Escape") await press(node, "Escape");
      else if (cancel === "blur") window.dispatchEvent(new Event("blur"));
      else send(node, cancel, x + 42, y);
      await t.frame();
      t.assert(viewport() && crop() === square, "Lost crop adjustments on " + cancel);
      send(node, "pointerup", x + 42, y);
    }
    send(target, "pointerdown", x, y);
    for (const offset of [15, 28, 36, 56]) {
      send(node, "pointermove", x + offset, y);
      await t.frame();
    }
    send(node, "pointerup", x + 56, y);
    await t.frame();
    const moved = crop();
    await press(node, "z", { metaKey: true });
    t.assert(crop() === square, "Drag required more than one undo");
    await press(node, "z", { metaKey: true, shiftKey: true });
    t.assert(crop() === moved, "Redo lost the exact move");
    const angle = find("水平校正角度");
    angle.focus();
    t.change(angle, 4.1);
    await t.frame();
    t.change(angle, 6.3);
    await t.frame();
    angle.blur();
    await t.frame();
    await press(node, "z", { ctrlKey: true });
    t.assert(crop() === moved, "Typing an angle created multiple history steps");
    t.assert(JSON.stringify(stored().cropsByPath) === previous, "Local draft mutated the active photograph");
    await click(button("应用调整", q(".crop-dialog")));
    await t.waitFor(() => !!stored().cropsByPath?.[paths[0]], "Crop did not apply");
    await press(q(".design-canvas"), "z", { ctrlKey: true });
    await t.waitFor(
      () => !stored().cropsByPath?.[paths[0]],
      "Applying a crop created more than one workspace step",
    );
    return {
      escape: true,
      cancels: 4,
      motion: !reduced,
      localUndo: true,
      globalUndo: true,
      angleGrouping: true,
    };
  } finally {
    cleanup();
  }
})();
