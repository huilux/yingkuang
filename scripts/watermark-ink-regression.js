// Exercise a canvas attached to the real editor. A detached canvas alone
// cannot catch numeric font features inherited from the surrounding UI.
(async () => {
  const { assert } = await import("/scripts/konva-test-utils.js");
  const { ensureFontsLoaded } = await import("/src/font-library.ts");
  const { builtInTemplates, resolveLayerText } = await import("/src/editor-model.ts");
  const { layoutWatermarkText, paintWatermarkText } = await import("/src/watermark-text.ts");
  const { resolveBrowserLayout } = await import("/src/browser-layout.ts");
  const { freezeExportText } = await import("/src/browser-export-text.ts");
  const source = builtInTemplates().find((t) => t.id === "wm-009").layouts.landscape;
  const photo = {
    width: 1500,
    height: 1000,
    metadata: {
      focalLength: "60mm",
      aperture: "f/5.6",
      shutter: "1/60s",
      iso: "ISO125",
      exposureBias: "-1.33EV",
    },
  };
  const newFamilies = ["Noto Sans SC", "Noto Serif SC", "Roboto Condensed"];
  await ensureFontsLoaded([...newFamilies, ...source.layers.map((l) => l.fontFamily)]);
  const doc = resolveBrowserLayout(source, photo);
  const editor = document.querySelector(".design-canvas .konvajs-content");
  const probe = document.createElement("canvas");
  probe.width = 1850;
  probe.height = 230;
  const attached = probe.cloneNode();
  editor.appendChild(attached);
  function spans(canvas, layout, zoom) {
    const ctx = canvas.getContext("2d");
    return layout.runs.map((run) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.translate(8, 8);
      ctx.scale(zoom, zoom);
      paintWatermarkText(ctx, { ...layout, runs: [run] }, "#ffffff");
      ctx.restore();
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let left = Infinity,
        right = -1;
      for (let i = 3; i < pixels.length; i += 4)
        if (pixels[i] > 80) {
          const x = ((i - 3) / 4) % canvas.width;
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
      return { left, right };
    });
  }
  const gaps = [];
  try {
    for (const id of ["shutter", "ev", "iso", "focalLength", "aperture"]) {
      const l = doc.layers.find((l) => l.id === id);
      const text = resolveLayerText(l, photo);
      for (const zoom of [2.55, 4]) {
        const layout = layoutWatermarkText(l, text);
        const rendered = spans(attached, layout, zoom),
          expected = spans(probe, layout, zoom);
        for (const [i, b] of rendered.entries()) {
          if (!layout.runs[i].text.trim()) continue;
          if (i && (id === "shutter" || id === "ev") && i === rendered.length - 1) {
            const clear = b.left - rendered[i - 1].right - 1;
            assert(clear >= 1, text + " has " + clear + " px between its last runs");
            gaps.push(clear);
          }
          assert(
            Math.abs(b.left - expected[i].left) <= 1 && Math.abs(b.right - expected[i].right) <= 1,
            "Mounted and measured ink differ for " + text,
          );
        }
      }
    }
    let mixedChecks = 0;
    for (const fontFamily of newFamilies) {
      for (const fontWeight of [400, 500, 600, 700]) {
        for (const text of ["1/60s", "60mm", "ISO125", "曝光补偿 -1.33 EV"]) {
          const layout = layoutWatermarkText({ fontFamily, fontWeight, fontSize: 32 }, text);
          const actual = spans(attached, layout, 3);
          const expected = spans(probe, layout, 3);
          const label = fontFamily + " " + fontWeight + " " + text;
          assert(layout.width * 3 + 8 < probe.width && actual.length > 1, label + " not measurable");
          for (const [i, box] of actual.entries()) {
            assert(
              Number.isFinite(box.left) &&
                Math.abs(box.left - expected[i].left) <= 1 &&
                Math.abs(box.right - expected[i].right) <= 1,
              label + " measurement mismatch",
            );
            if (i) assert(box.left > actual[i - 1].right, label + " adjacent glyphs overlap");
          }
          mixedChecks++;
        }
      }
    }
    const output = freezeExportText(doc, photo, true);
    const ev = output.layers.find((l) => l.id === "ev").customValue;
    assert((ev.match(/EV/gi) || []).length === 1 && ev.includes("-1.33"), "Incorrect EV caption " + ev);
    const row = output.layers.filter((l) => ["focalLength", "aperture", "shutter", "iso"].includes(l.id));
    assert(
      row.length === 4 && row.every((l) => l.fontSize === row[0].fontSize),
      "Inconsistent exposure sizes",
    );
    return { gaps, ev, mixedChecks, consistentSize: true };
  } finally {
    attached.remove();
  }
})();
