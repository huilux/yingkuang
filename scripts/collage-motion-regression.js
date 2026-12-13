// Keep the native release/blur checks in desktop smoke tests. Synthetic
// pointers don't have a platform capture owner in WebKitGTK.
(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { studioFixture } = await import("/scripts/studio-test-utils.js");
  const { host, q, all, stored, previews, exports, press, click, button, cleanup } = await studioFixture(6);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const stage = () => q(".contact-sheet-stage");
  const paper = () => q(".contact-sheet-paper");
  const control = (label) => q('[aria-label="' + label + '"]');
  const ready = () => paper()?.dataset.ready === "true" && !q(".collage-outgoing") && !paper().dataset.reflow;
  const idle = async () => {
    await t.waitFor(ready, "The last frame did not settle", 6000);
    await t.frame();
  };
  const selected = () => q(".collage-target strong").textContent;
  const check = (condition, reason) => t.assert(condition, reason);
  const delay = (n) => new Promise((r) => setTimeout(r, n));
  const center = (i) => {
    const box = q('[data-slot="' + i + '"] > rect').getBoundingClientRect();
    return [box.x + box.width / 2, box.y + box.height / 2];
  };
  const point = async (type, coord) => {
    const node = paper();
    node.setPointerCapture = () => {};
    node.dispatchEvent(
      new PointerEvent(type, {
        pointerId: 55,
        pointerType: "mouse",
        isPrimary: true,
        clientX: coord[0],
        clientY: coord[1],
        buttons: type === "pointerup" ? 0 : 1,
        button: 0,
        bubbles: true,
        cancelable: true,
      }),
    );
    await t.frame();
  };
  const snapshot = () => JSON.stringify(stored().collages);
  const order = () =>
    stored()
      .collages.find((s) => s.id === stored().activeCollage)
      .members.map((m) => m.photo)
      .join();
  const motionSeen = new Set();
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      const el = record.target;
      if (el instanceof SVGSVGElement && el.dataset.reflow) motionSeen.add(el.dataset.reflow);
      if (el instanceof HTMLElement && el.dataset.changingSheet) motionSeen.add("draft");
    }
  });
  observer.observe(host, {
    subtree: true,
    attributes: true,
    attributeFilter: ["data-changing-sheet", "data-reflow"],
  });
  try {
    const docs = JSON.stringify(stored().documentsByPath),
      checks = JSON.stringify(stored().checkedPaths);
    await click(control("拼图"));
    await idle();
    await delay(275);
    await click(button("主图左", q(".contact-sheet-dialog")));
    await t.waitFor(() => stored().collages?.length, "Layout did not save");
    if (!reduced) {
      check(motionSeen.has("layout"), "No animation for layout change");
      const moving = all(".collage-slot image[transform]");
      check(moving.length, "No photographs moved");
      for (const el of moving) {
        const m = el.transform.baseVal.consolidate().matrix;
        t.near(m.a, m.d, "Photo was stretched", 0.0001);
      }
    }
    await click(button("主图右", q(".contact-sheet-dialog")));
    await click(button("画报", q(".contact-sheet-dialog")));
    await click(button("自动", q(".contact-sheet-dialog")));
    await idle();
    check(
      !q(".collage-slot image[transform],.collage-slot clipPath rect[transform]"),
      "Interrupted layout transforms left behind",
    );
    check(order() === "0,1,2,3,4,5", "Changing the layout reordered the sources");
    await click(button("随照片", q(".contact-sheet-dialog")));
    await idle();
    const initial = snapshot(),
      from = center(0),
      to = center(3);
    await point("pointerdown", from);
    await point("pointermove", to);
    check(q(".collage-drop-hint").textContent.includes("松开交换"), "No provisional destination");
    check(
      snapshot() === initial && previews.length === 0 && exports.length === 0,
      "Hover wrote draft history, an HD preview or an output",
    );
    await idle();
    const target = paper().getAttribute("viewBox");
    const provisional = q(".collage-output-size").textContent;
    check(provisional.includes("预演") && provisional.includes("万像素"), "No provisional pixel count");
    await press(stage(), "Escape");
    await point("pointerup", to);
    await idle();
    check(
      snapshot() === initial && !q("[data-carry]") && paper(),
      "Escape committed the swap or dismissed the editor",
    );
    for (const cancel of ["pointercancel", "lostpointercapture", "blur", "outside"]) {
      await point("pointerdown", from);
      await point("pointermove", to);
      if (cancel === "blur") window.dispatchEvent(new Event("blur"));
      else if (cancel === "outside") await point("pointerup", [0, 0]);
      else await point(cancel, to);
      await t.frame();
      await idle();
      check(snapshot() === initial && !q("[data-carry]"), cancel + " lost or committed the dragged photo");
    }
    await point("pointerdown", from);
    await point("pointermove", to);
    await idle();
    await point("pointerup", to);
    await idle();
    check(order() === "3,1,2,0,4,5", "Wrong source after automatic reflow");
    check(
      paper().getAttribute("viewBox") === target &&
        provisional.endsWith(q(".collage-output-size").textContent),
      "Paper changed after drop",
    );
    check(selected() === "Photo-0.jpg", "Moved photo lost its selection");
    await press(stage(), "z", { ctrlKey: true });
    await idle();
    check(
      snapshot() === initial && selected() === "Photo-0.jpg",
      "Undo moved the selection to a different photo",
    );
    await press(stage(), "z", { ctrlKey: true, shiftKey: true });
    await idle();
    check(order() === "3,1,2,0,4,5" && selected() === "Photo-0.jpg", "Redo lost the moved photo");
    await press(stage(), "ArrowRight", { altKey: true });
    await idle();
    check(order() === "3,1,2,4,0,5" && selected() === "Photo-0.jpg", "Alt+Arrow did not follow the source");
    if (!reduced) check(motionSeen.has("exchange"), "No motion for photo exchange");
    const first = stored().activeCollage;
    if (!q(".draft-shelf")) await click(control("拼图草稿列表"));
    await click(control("复制拼图"));
    await idle();
    const duplicate = stored().activeCollage;
    check(first !== duplicate, "Duplicate did not activate");
    check(control("撤销拼图操作").disabled, "Duplicate inherited undo history");
    const orderAtCopy = order();
    const open = (id) => q('[data-id="' + id + '"] .draft-open');
    await click(q("#contact-tab-marks"));
    await t.frame();
    const panel = q(".contact-settings-scroll");
    panel.scrollTop = 137;
    const scroll = panel.scrollTop;
    // Capture at insertion. A slow renderer may have removed the entire
    // 208 ms transition by the time a double requestAnimationFrame resolves.
    const samples = [];
    const outgoing = new MutationObserver((changes) => {
      for (const change of changes) for (const layer of change.addedNodes) {
        if (!(layer instanceof HTMLElement) || !layer.matches(".collage-outgoing")) continue;
        const ids = all(".contact-sheet-stage [id]").map((n) => n.id);
        samples.push({
          inert: layer.inert,
          hidden: layer.getAttribute("aria-hidden") === "true",
          ignoresPointer: getComputedStyle(layer).pointerEvents === "none",
          unique: new Set(ids).size === ids.length,
        });
      }
    });
    outgoing.observe(stage(), { childList: true });
    try {
      await click(open(first));
    } finally {
      outgoing.disconnect();
    }
    if (reduced) check(!samples.length, "Reduced motion still created an outgoing sheet");
    else {
      check(samples.length === 1, "Expected one outgoing sheet");
      const sample = samples[0];
      check(sample.inert && sample.hidden && sample.ignoresPointer, "Outgoing view received interactions");
      check(sample.unique, "Crossfade reused a clip path identifier");
    }
    await idle();
    check(
      q("#contact-tab-photo").getAttribute("aria-selected") === "true" && selected() === "Photo-0.jpg",
      "Draft did not remember its tool and photo",
    );
    await press(stage(), "z", { ctrlKey: true });
    await idle();
    check(
      order() !== orderAtCopy && selected() === "Photo-0.jpg",
      "Returning to a draft lost its undo stack",
    );
    await click(open(duplicate));
    await idle();
    check(order() === orderAtCopy && control("撤销拼图操作").disabled, "Undo crossed into the copy");
    check(q("#contact-tab-marks").getAttribute("aria-selected") === "true", "Watermark tab lost on return");
    t.near(panel.scrollTop, scroll, "Tool scroll position lost", 1);
    await click(open(first));
    await click(open(duplicate));
    await click(open(first));
    await idle();
    check(
      stored().activeCollage === first && !q(".collage-outgoing"),
      "Rapid draft switching retained the wrong surface",
    );
    await press(stage(), "z", { ctrlKey: true, shiftKey: true });
    await idle();
    check(order() === orderAtCopy, "Returning to a draft lost its redo stack");
    if (reduced) check(!motionSeen.size, "Motion played despite reduced motion");
    else check(motionSeen.has("draft"), "Missing draft dissolve");
    const shell = q(".app-shell");
    for (const mode of ["quiet", "off"]) {
      shell.dataset.motion = mode;
      motionSeen.clear();
      await click(open(duplicate));
      await idle();
      await click(open(first));
      await idle();
      await press(stage(), "ArrowLeft", { altKey: true });
      await idle();
      check(!motionSeen.has("exchange") && !motionSeen.has("layout"), "Tile movement in " + mode);
      if (mode === "off") check(!motionSeen.size, "Disabled effects still played a draft transition");
    }
    await click(button("高清预览此页", q(".contact-sheet-dialog")));
    await t.waitFor(
      () => previews.length && q(".contact-sheet-preview img"),
      "Clean proof unavailable after motion",
    );
    const sent = previews.at(-1).items[0].contactSheet;
    check(
      sent.items.map((i) => stored().paths.indexOf(i.path)).join() === order(),
      "Proof order differs from the settled arrangement",
    );
    check(
      JSON.stringify(stored().documentsByPath) === docs && JSON.stringify(stored().checkedPaths) === checks,
      "Drag changed workspace contents",
    );
    return {
      reduced,
      layouts: true,
      unwarped: true,
      adaptive: true,
      provisional: true,
      cancellations: 5,
      keyboard: true,
      independentUndo: true,
      undoFollowsPhoto: true,
      perDraftTools: true,
      restoredScroll: scroll,
      stableProof: true,
    };
  } finally {
    observer.disconnect();
    cleanup();
  }
})();
