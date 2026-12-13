(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { studioFixture } = await import("/scripts/studio-test-utils.js");
  const { q, all, click, press, stored, cleanup, paths, button, exports } = await studioFixture(4);
  const by = (title) => q('[aria-label="' + title + '"]');
  const proof = () => q(".export-layout-image img");
  const sel = () => q(".proof-navigation").textContent;
  const next = () => by("下一张导出样例");
  const field = (label) => q('input[aria-label="' + label + '"]');
  try {
    const checked = JSON.stringify(stored().checkedPaths);
    await click(all(".photo-open-button")[1]);
    await t.waitFor(() => stored().activePath === paths[1], "Activation missing");
    await click(by("导出照片"));
    await t.waitFor(() => proof()?.naturalWidth, "No ready proof");
    t.assert(
      sel().includes("2 / 4") && proof().alt.includes("Photo-1"),
      "Export started on a different photo",
    );
    const first = proof(),
      initialURL = first.src;
    const rendered = [];
    const observer = new MutationObserver((entries) => rendered.push(...entries));
    observer.observe(q(".export-layout-image"), { subtree: true, childList: true, attributes: true });
    const quality = field("JPEG 质量");
    for (const n of [75, 55, 82, 89]) {
      t.change(quality, n);
      await t.frame();
    }
    await click(q("#export-tab-naming"));
    const suffix = q("#export-panel-naming input[type=text]") || q("#export-panel-naming .text-input");
    if (suffix && !suffix.disabled) {
      t.change(suffix, "-proof");
      await t.frame();
    }
    await click(q("#export-tab-image"));
    await new Promise((r) => setTimeout(r, 250));
    observer.disconnect();
    t.assert(
      first === proof() && proof().src === initialURL && !rendered.length,
      "Quality or file changes flashed a fresh proof",
    );
    await press(next(), "PageDown");
    await t.waitFor(() => proof()?.alt.includes("Photo-2"), "PageDown did not move the proof");
    await press(next(), "PageUp");
    await t.waitFor(() => proof()?.alt.includes("Photo-1"), "PageUp did not return to the proof");
    t.assert(
      proof() === first && first.complete && first.naturalWidth > 0,
      "Returning to a proof recreated its image",
    );
    await click(button("已选 4", q(".export-destination")));
    await t.frame();
    t.assert(sel().includes("2 / 4"), "Changing ranges dropped an eligible proof");
    await click(q(".export-compression summary"));
    await click(button("生成实际 JPEG 压缩预览", q(".export-main")));
    await t.waitFor(
      () => all(".compression-pane img").every((i) => i.complete) && all(".compression-pane").length === 2,
      "JPEG proofs never loaded",
    );
    const [a, b] = all(".compression-pane");
    t.change(field("压缩对比缩放"), 275);
    await t.frame();
    t.assert(a.scrollWidth > a.clientWidth, "Magnification was ignored");
    a.scrollLeft = 12;
    a.scrollTop = 17;
    await t.frame();
    await t.frame();
    const close = (p, q, k) =>
      t.near(p[k] / p["scrollWidth"], q[k] / q["scrollWidth"], "JPEG comparison drifted: " + k, 0.012);
    close(a, b, "scrollLeft");
    close(a, b, "scrollTop");
    const left = a.scrollLeft;
    await press(b, "ArrowRight");
    await t.frame();
    t.assert(a.scrollLeft > left, "Keyboard pan did not reach the other side");
    close(a, b, "scrollLeft");
    await new Promise((r) => setTimeout(r, 260));
    const settings = q(".export-main");
    settings.scrollTop = settings.scrollHeight;
    await t.frame();
    const offset = settings.scrollTop;
    t.assert(offset > 0, "Long settings fixture no longer scrolls");
    await click(q("#export-tab-naming"));
    await click(q("#export-tab-image"));
    await t.frame();
    t.near(settings.scrollTop, offset, "Export controls did not restore their position", 1);
    await click(next());
    await t.frame();
    t.assert(
      !q(".compression-pane") &&
        JSON.stringify(stored().checkedPaths) === checked &&
        stored().activePath === paths[1],
      "Proof navigation leaked state",
    );
    await click(q("[data-export-close]"));
    t.assert(!exports.length, "Inspection ran the export queue");
    return {
      followsEditor: true,
      qualityDoesNotRerender: true,
      pageKeys: true,
      linkedZoomAndPan: true,
      tabScroll: true,
      scopeIntact: true,
    };
  } finally {
    cleanup();
  }
})();
