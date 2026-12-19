// Test rendered letter bounds as well as the distance between the caption and date.
(async () => {
  const { assert } = await import("/scripts/konva-test-utils.js");
  const { ensureFontsLoaded, previewFontRuns } = await import("/src/font-library.ts");
  const { builtInTemplates, calculateGeometry, layerPosition, resolveLayerText } =
    await import("/src/editor-model.ts");
  const { layoutWatermarkText, paintWatermarkText } = await import("/src/watermark-text.ts");
  const { resolveBrowserLayout } = await import("/src/browser-layout.ts");
  const { freezeExportText } = await import("/src/browser-export-text.ts");
  const { applyTemplateMode } = await import("/src/template-layout.ts");
  const { editableLayout } = await import("/src/document-layout.ts");
  const { checkPhoto } = await import("/src/workspace/photo-checks.ts");
  const ids = ["curated-film-polaroid", "curated-dark-matte-signature"];
  const selected = builtInTemplates().filter((t) => ids.includes(t.id));
  assert(selected.length === ids.length, "Expected both handwritten captions in the bundled catalog");
  await ensureFontsLoaded(
    selected.flatMap((t) => Object.values(t.layouts).flatMap((d) => d.layers.map((l) => l.fontFamily))),
  );
  await document.fonts.ready;
  assert(previewFontRuns("Caveat", "中文")[0].family === "Long Cang", "Lost handwriting fallback");
  const samples = [
    undefined,
    "After hours",
    "A moment in time",
    "Café des fleurs · 2026",
    "暮色里   Golden hour",
    "Beautiful深圳",
    "Travel深圳",
    "April深圳",
    "春日Summer",
    "Coffee, coffee, coffee, coffee, coffee",
    "海风与晚霞",
    "A quiet afternoon by the sea, somewhere on the other side of summer",
    "On the road\nAugust 2026",
    "A long walk\n沿海公路\nAfter sunset",
    "Wandering past the harbour\nPhotographs by Élodie\n夏日散步\n2026",
  ];
  const canvas = document.createElement("canvas");
  const host = document.querySelector(".design-canvas .konvajs-content");
  host.appendChild(canvas);
  let checked = 0,
    smallest = Infinity;
  let mixed = 0;
  try {
    for (const template of selected)
      for (const ratio of [1.5, 1, 16 / 9, 2 / 3, 9 / 16]) {
        const photo = {
          width: Math.round(1000 * ratio),
          height: 1000,
          metadata: { capturedAt: "2026:12:17 16:38:52" },
        };
        const original = template.layouts[ratio >= 1 ? "landscape" : "portrait"];
        const raw = structuredClone(original);
        const caption = raw.layers.find((l) => l.source === "custom");
        const date = raw.layers.find((l) => l.source === "capturedDate");
        assert(
          caption.fontFamily.startsWith("Caveat,") && !date.fontFamily.startsWith("Caveat"),
          "Date must keep its own typeface",
        );
        for (const sample of samples) {
          caption.customValue = sample ?? original.layers.find((l) => l.id === caption.id).customValue;
          const layout = resolveBrowserLayout(raw, photo);
          const geometry = calculateGeometry(photo, layout);
          const area = geometry.regions.bottom;
          const bounds = [caption, date].map(({ id }) => {
            const l = layout.layers.find((layer) => layer.id === id);
            const run = layoutWatermarkText(l, resolveLayerText(l, photo));
            const pos = layerPosition(l, geometry);
            const left = pos.x - run.width / 2,
              top = pos.y - run.height / 2 - area.y;
            const key = [template.id, ratio, sample, l.id].join("/");
            assert(!run.overflow, key + " does not fit");
            assert(
              left >= 0 && left + run.width <= area.width && top >= 0 && top + run.height <= area.height,
              key + " exceeds caption area",
            );
            canvas.width = Math.ceil(run.width + 150);
            canvas.height = Math.ceil(run.height + 150);
            const ctx = canvas.getContext("2d");
            ctx.translate(75, 75);
            // Inspect the two separate ink masks. A combined bounding box
            // cannot detect a Latin flourish crossing the first Han stroke.
            if (l.id === caption.id && run.runs.length === 2 && !/\s/.test(sample ?? "")) {
              let last = -1;
              for (const part of run.runs) {
                paintWatermarkText(ctx, { runs: [part] }, "#fff");
                const alpha = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
                let first = Infinity,
                  end = -1;
                for (let i = 3; i < alpha.length; i += 4) {
                  if (alpha[i] < 80) continue;
                  const x = ((i - 3) / 4) % canvas.width;
                  first = Math.min(first, x);
                  end = Math.max(end, x);
                }
                assert(first > last && end >= first, key + " has overlapping scripts");
                last = end;
                ctx.clearRect(-75, -75, canvas.width, canvas.height);
              }
              mixed++;
            }
            paintWatermarkText(ctx, run, "#ffffff");
            const image = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
            let x0 = Infinity,
              x1 = -1,
              y0 = Infinity,
              y1 = -1;
            for (let i = 3; i < image.length; i += 4)
              if (image[i] > 48) {
                const pixel = (i - 3) / 4,
                  x = pixel % canvas.width,
                  y = Math.floor(pixel / canvas.width);
                x0 = Math.min(x0, x);
                x1 = Math.max(x1, x);
                y0 = Math.min(y0, y);
                y1 = Math.max(y1, y);
              }
            const lines = run.text.split("\n");
            if (lines.length > 1) {
              // Accent marks can shift the clear gap away from the geometric
              // midpoint. Require a full blank scanline between consecutive
              // painted masks, including ascenders and descenders.
              const step = run.height / lines.length;
              let previousEnd = -1;
              for (const [index, text] of lines.entries()) {
                if (!text.trim()) continue;
                const parts = run.runs.filter((part) => Math.floor(part.baseline / step) === index);
                assert(
                  parts
                    .map((p) => p.text)
                    .join("")
                    .replace(/\s/g, "") === text.replace(/\s/g, ""),
                  key + " lost a line",
                );
                ctx.clearRect(-75, -75, canvas.width, canvas.height);
                paintWatermarkText(ctx, { runs: parts }, "#fff");
                const mask = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
                let first = Infinity,
                  last = -1;
                for (let i = 3; i < mask.length; i += 4) {
                  if (mask[i] <= 48) continue;
                  const y = Math.floor((i - 3) / 4 / canvas.width);
                  first = Math.min(first, y);
                  last = Math.max(last, y);
                }
                assert(last >= first && first > previousEnd + 1, key + " has touching lines " + index);
                previousEnd = last;
              }
            }
            const box = {
              left: left + x0 - 75,
              right: left + x1 - 75,
              top: top + y0 - 75,
              bottom: top + y1 - 75,
            };
            assert(
              x1 >= x0 && box.left >= 0 && box.right < area.width && box.top >= 0 && box.bottom < area.height,
              key + " clips ink",
            );
            return box;
          });
          const [titleBox, dateBox] = bounds;
          const gap = Math.max(dateBox.top - titleBox.bottom, dateBox.left - titleBox.right);
          assert(gap >= 8, template.id + " has insufficient date clearance for " + sample);
          smallest = Math.min(smallest, gap);
          const frozen = freezeExportText(layout, photo, true);
          const output = frozen.layers.find((l) => l.id === caption.id);
          assert(output.customValue === caption.customValue, "Caption changed on export");
          assert(!output.textOptions && output.fontSize <= caption.fontSize, "Unresolved export font size");
          checked++;
        }
        caption.customValue = "Morning\n".repeat(20) + "Night";
        let blocked = false;
        try {
          freezeExportText(resolveBrowserLayout(raw, photo), photo, true);
        } catch (error) {
          blocked = error.message.includes("超出文字限高");
        }
        assert(blocked, "Excessive caption must stop export");
      }
    assert(mixed >= 40, "Missing adjoining Chinese and English coverage");
    const photo = {
      id: "narrow",
      width: 1500,
      height: 1000,
      metadata: { capturedAt: "2026:12:17 16:38:52" },
    };
    const polaroid = selected.find((t) => t.id === "curated-film-polaroid");
    const narrow = builtInTemplates().find((t) => t.id === "solid-white").layouts.landscape;
    const raw = applyTemplateMode(narrow, polaroid, photo, "layers");
    const fitted = resolveBrowserLayout(raw, photo);
    const [note, date] = fitted.layers;
    const geometry = calculateGeometry(photo, fitted);
    const a = layoutWatermarkText(note, resolveLayerText(note, photo));
    const b = layoutWatermarkText(date, resolveLayerText(date, photo));
    const clearance =
      layerPosition(date, geometry).y - layerPosition(note, geometry).y - (a.height + b.height) / 2;
    assert(clearance >= 3.9, "Watermark-only application overlaps the date");
    assert(
      freezeExportText(fitted, photo, true).layers[0].fontSize === a.fontSize,
      "Export lost margin fitting",
    );
    assert(editableLayout(raw, fitted).layers[0].fontSize === 60, "Fit became an authored edit");
    const check = (doc) => checkPhoto(new WeakMap(), photo, doc, new AbortController().signal);
    assert(!(await check(fitted)).some((i) => i.blocking), "A fitting note was rejected");
    raw.layers[0].customValue = "沿海公路\nAfter sunset";
    const tight = resolveBrowserLayout(raw, photo);
    assert(
      (await check(tight)).some((i) => i.blocking && i.message.includes("留白不足")),
      "Batch missed a tight margin",
    );
    let blocked = false;
    try {
      freezeExportText(tight, photo, true);
    } catch (error) {
      blocked = error.message.includes("留白不足");
    }
    assert(blocked, "Clipped text must not reach the native exporter");
    raw.layers[1].visible = false;
    assert(
      !(await check(resolveBrowserLayout(raw, photo))).some((i) => i.blocking),
      "A hidden date still occupied space",
    );
    const maxLength = structuredClone(polaroid.layouts.landscape);
    maxLength.layers = maxLength.layers.slice(0, 1);
    Object.assign(maxLength.layers[0], {
      region: "canvas",
      fontFamily: "Space Mono",
      fontSize: 20,
      customValue: "A".repeat(2000),
      textOptions: { maxWidth: 75, wrap: true },
    });
    assert(
      (await check(maxLength)).some((i) => i.blocking && i.message.includes("2000")),
      "Batch missed frozen length",
    );
    let lengthBlocked = false;
    try {
      freezeExportText(maxLength, photo, true);
    } catch (error) {
      lengthBlocked = error.message.includes("2000");
    }
    assert(lengthBlocked, "Wrapped content exceeded the native character limit");
    return { checked, mixed, smallestInkGap: smallest, clearance, tightMarginBlocked: blocked };
  } finally {
    canvas.remove();
  }
})();
