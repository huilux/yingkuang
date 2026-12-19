// Compare observations at the editor, check and export boundaries. A matching
// center is insufficient if a font changes the actual width of the ink.
(async () => {
  const { builtInTemplates, calculateGeometry, layerPosition, resolveLayerText, templateLayoutFor } =
    await import("/src/editor-model.ts");
  const { resolveBrowserLayout, measureBrowserLayers } = await import("/src/browser-layout.ts");
  const { prepareExportDocument } = await import("/src/browser-export-text.ts");
  const { layoutWatermarkText } = await import("/src/watermark-text.ts");
  const { layoutIssues, releaseLayoutRules, commitArrangement } = await import("/src/document-layout.ts");
  const { arrangeSelection, moveSelection } = await import("/src/selection-model.ts");
  const { ensureFontsLoaded, builtinFonts } = await import("/src/font-library.ts");
  await ensureFontsLoaded(builtinFonts.map((f) => f.value));
  await document.fonts.ready;
  const photo = {
    width: 1920,
    height: 1280,
    id: "test",
    path: "demo.jpg",
    fileName: "demo.jpg",
    thumbnailDataUrl: "/demo.jpg",
    metadata: {
      make: "SONY",
      model: "ILCE-7M4",
      camera: "ILCE-7M4",
      iso: "ISO125",
      focalLength: "60mm",
      aperture: "f/5.6",
      shutter: "1/60s",
      lens: "FE 50mm F1.4 GM",
      capturedAt: "2026:12:17 16:38:52",
    },
  };
  const templates = builtInTemplates();
  const doc = (id) => structuredClone(templates.find((t) => t.id === id).layouts.landscape);
  const errors = [];
  const check = (value, message) => {
    if (!value) errors.push(message);
  };
  const printed = (d, p = photo) => {
    try {
      return prepareExportDocument(d, p);
    } catch (e) {
      errors.push(e.message);
    }
  };
  const notes = (d) => layoutIssues(resolveBrowserLayout(d, photo), photo, layoutWatermarkText);
  // Advances measured independently on the pinned upstream face at its
  // default optical size, 60 em units high and weight 700.
  const time = doc("wm-010");
  for (const l of time.layers.filter((l) => l.groupId === "timestamp")) {
    l.fontSize = 60;
    const box = layoutWatermarkText(l, resolveLayerText(l, photo));
    check(
      Math.abs(box.width - (l.id === "capturedDate" ? 326.015625 : 257.8125)) < 1,
      l.id + " advance " + box.width,
    );
  }
  printed(time);
  const line = doc("wm-010");
  for (const l of line.layers.filter((l) => l.groupId === "timestamp")) l.lineHeight = 1.5;
  check(!notes(line).length, "single-line leading blocked unchanged ink");
  printed(line);
  const cn = doc("wm-010");
  for (const l of cn.layers) {
    l.fontSize = 76;
    l.lineHeight = 0.8;
  }
  const cnPhoto = { ...photo, metadata: { ...photo.metadata, model: "旅行日记" } };
  check(
    layoutIssues(resolveBrowserLayout(cn, cnPhoto), cnPhoto, layoutWatermarkText).some((i) =>
      i.message.includes("重叠"),
    ),
    "ink extending beyond the line box escaped preflight",
  );
  for (const [id, action] of [
    ["curated-editorial-jp-vertical", "center-y"],
    ["curated-blur-dual-pill", "right"],
    ["wm-003", "bottom"],
  ]) {
    const d = doc(id),
      display = resolveBrowserLayout(d, photo),
      g = calculateGeometry(photo, d);
    const ids = d.distributions
      .find((r) => r.layerIds.includes("iso"))
      .layerIds.filter((i) => id !== "wm-003" || d.layers.find((l) => l.id === i).groupId === "exposure");
    const ref = action === "bottom" ? "canvas" : "photo";
    const patches = arrangeSelection(
      action,
      ref,
      measureBrowserLayers(display, photo, ids),
      display.layers,
      g,
      display.regions,
    );
    commitArrangement(d, patches, action, ref, g, display, (doc) => resolveBrowserLayout(doc, photo));
    if (action === "bottom") {
      check(!notes(d).length, "date and exposure ink have a visible gap");
      printed(d);
    } else
      check(
        notes(d).some((i) => i.message.includes("重叠")),
        id + " outline intersects metadata",
      );
  }
  // Even when browser hinting clears the other line, export must send the
  // native renderer enough information to check a one-pixel near miss.
  const close = doc("wm-004");
  for (const l of close.layers)
    if (["exposure", "timestamp"].includes(l.groupId)) {
      l.fontSize = 50;
      l.lineHeight = 1;
    }
  const request = prepareExportDocument(close, photo);
  check(
    request.inkPairs?.some((pair) => pair.includes("shutter") && pair.includes("capturedTime")),
    "missing native rounding check",
  );
  check(!("inkPairs" in close), "transient candidate list leaked to the session");
  const shifted = doc("curated-minimal-classic-bar"),
    display = resolveBrowserLayout(shifted, photo);
  const geom = calculateGeometry(photo, shifted);
  const patches = moveSelection(
    display.layers.filter((l) => l.id === "sep-3"),
    geom,
    { x: -5, y: 0 },
  );
  releaseLayoutRules(shifted, patches, geom, display, (d) => resolveBrowserLayout(d, photo));
  for (const { id, patch } of patches)
    Object.assign(
      shifted.layers.find((l) => l.id === id),
      patch,
    );
  shifted.frame.canvasRatio = 480 / 203;
  const original = JSON.stringify(shifted);
  const settings = { size: "exact", format: "jpeg", width: 480, height: 203, quality: 80 };
  const out = prepareExportDocument(shifted, photo, settings);
  const [left, dot, right] = measureBrowserLayers(out, photo, ["shutter", "sep-3", "iso"]).map(
    (item) => item.bounds,
  );
  const px = 480 / calculateGeometry(photo, out).width;
  check(
    (dot.x - left.x - left.width) * px >= 1 && (right.x - dot.x - dot.width) * px >= 1,
    "manual offset consumed printed separator clearance",
  );
  check(
    JSON.stringify(shifted) === original &&
      shifted.distributions
        .find((r) => r.layerIds.includes("iso"))
        .offsets.some((v) => Math.abs(v + 5) < 0.01),
    "lost the authored correction",
  );
  const smallTitle = doc("curated-social-4x5-palette");
  smallTitle.frame.canvasRatio = 128 / 85;
  const titlePhoto = { ...photo, metadata: { ...photo.metadata, camera: "Sony α7S II", model: "ILCE-7SM2" } };
  try {
    prepareExportDocument(smallTitle, titlePhoto, { ...settings, width: 128, height: 85 });
  } catch (e) {
    errors.push("palette clearance at 128 × 85: " + e.message);
  }
  // Pasted controls must be normalized before measuring and before the snapshot leaves the editor.
  const captions = doc("wm-010");
  delete captions.alignments;
  delete captions.distributions;
  captions.frame.canvasRatio = 1.5;
  captions.frame.paddingX = captions.frame.paddingY = 0;
  for (const region of Object.values(captions.regions)) region.enabled = false;
  const base = captions.layers[2];
  delete base.textOptions;
  captions.layers = ["A\tB", "ISO125", "PHOTO", "EXIF"].map((customValue, i) => ({
    ...base,
    id: String(i),
    source: "custom",
    customValue,
    region: "canvas",
    x: i % 2 ? 0.75 : 0.25,
    y: i < 2 ? 0.5 : 0.25,
    fontSize: 64,
    fontWeight: 700,
    letterSpacing: 0,
    groupId: i % 2 ? "right" : "left",
  }));
  check(printed(captions)?.layers[0].customValue === "A B", "tab was frozen as a missing glyph");
  check(captions.layers[0].customValue === "A\tB", "paste changed the authored caption");
  const family = builtinFonts.find((f) => f.family === "Outfit").value;
  for (const l of captions.layers) Object.assign(l, { fontFamily: family, fontSize: 32 });
  Object.assign(captions.layers[0], { customValue: "FUJIFILM X-T5", x: 0.46716439437866203 });
  captions.layers[1].x = 0.5718115336100259;
  // The near pair needs native confirmation. Exact kerning can change
  // whether the final glyphs touch even at the same centers.
  const boundary = printed(captions);
  check(
    boundary?.inkPairs?.some((pair) => pair.includes("0") && pair.includes("1")),
    "missing edge verification",
  );
  captions.layers[1].x = captions.layers[0].x;
  check(
    notes(captions).some((i) => i.message.includes("重叠")),
    "deep overlap escaped the editor",
  );
  // Fractional origins may cover two columns at the text boundary in
  // WebKit while the native output has a one-pixel gap.
  for (const l of captions.layers) l.fontSize = 58;
  Object.assign(captions.layers[0], { customValue: "FUJIFILM X-T5 | 35mm  ƒ/1.4", x: 0.44015994397799174 });
  captions.layers[1].x = 0.750057980928421;
  for (const [design, width, height, a, b] of [
    [captions, 480, 320, "0", "1"],
    [doc("wm-003"), 320, 64, "brand", "divider"],
  ]) {
    design.frame.canvasRatio = width / height;
    try {
      const frozen = prepareExportDocument(design, photo, { ...settings, width, height });
      check(
        frozen.inkPairs?.some((pair) => pair.includes(a) && pair.includes(b)),
        "edge pair missing " + a,
      );
    } catch (error) {
      errors.push("browser rejected edge pair " + a + " " + error);
    }
  }
  // At low JPEG quality the four-pixel floor brings the edge of a dot
  // next to the rule. Native coverage is disjoint for this fractional center.
  const { prepareCellDocument } = await import("/src/browser-export-text.ts");
  const cell = { width: 80, height: 80, zoom: 1, fit: "contain", x: 0.5, y: 0.5, left: 0, top: 0 };
  try {
    const proof = prepareCellDocument(doc("curated-editorial-pantone-card"), photo, cell, 0, {
      ...settings,
      size: "original",
      quality: 1,
    });
    check(
      proof.inkPairs?.some((pair) => pair.includes("rule") && pair.some((id) => id.startsWith("sep-"))),
      "the dot and hairline need a native check",
    );
  } catch (error) {
    errors.push("premature dot rejection " + error);
  }
  // A few antialiased samples on the tips of glyphs do not prove an
  // intersection. Recheck these at the final integer origins in Rust.
  const square = {
    ...photo,
    width: 1280,
    metadata: {
      ...photo.metadata,
      make: "OM DIGITAL SOLUTIONS",
      model: "OM-1MarkII",
      camera: "OM-1MarkII",
      focalLength: "500mm",
      shutter: "1/32000s",
      iso: "ISO51200",
    },
  };
  const portrait = { ...photo, width: 850 };
  for (const [name, p, action, ids] of [
    ["wm-001", square, "center-x", ["brand", "divider"]],
    ["wm-009", square, "left", ["divider", "gear"]],
    ["curated-social-4x5-white", portrait, "left", ["sep-1", "aperture"]],
    ["curated-social-4x5-palette", portrait, "left", ["aperture", "sep-2"]],
  ]) {
    const src = templateLayoutFor(
      templates.find((t) => t.id === name),
      p,
    );
    const draft = structuredClone(src);
    const view = resolveBrowserLayout(src, p);
    const geometry = calculateGeometry(p, view);
    const patches = arrangeSelection(
      action,
      "selection",
      measureBrowserLayers(view, p, ids),
      view.layers,
      geometry,
      view.regions,
    );
    commitArrangement(draft, patches, action, "selection", geometry, view, (v) => resolveBrowserLayout(v, p));
    const snapshot = printed(draft, p);
    check(
      snapshot?.inkPairs?.some((pair) => ids.every((id) => pair.includes(id))),
      "check " + name + "/" + ids.join(" + "),
    );
  }
  const squarePhoto = { ...photo, width: 1000, height: 1000 };
  const shapes = doc("wm-001");
  const proto = shapes.layers.find((l) => l.source === "shape");
  delete shapes.alignments;
  delete shapes.distributions;
  for (const r of Object.values(shapes.regions)) {
    r.enabled = false;
    r.extra = 0;
  }
  Object.assign(shapes.frame, { paddingX: 0, paddingY: 0, canvasRatio: 1 });
  shapes.layers = [0, 1, 2, 3].map((i) => ({
    ...proto,
    id: "a" + i,
    groupId: i < 2 ? "first" : "second",
    region: "canvas",
    x: i === 3 ? 0.82 : 0.5,
    y: i === 1 ? 0.14 : 0.5,
    opacity: 1,
    rotation: 0,
    shapeOptions: { kind: "line", width: 20, height: 2 },
  }));
  const [a, , b] = shapes.layers;
  const checked = (design, p, first, second, label, mustBeClear = false) => {
    const warnings = layoutIssues(resolveBrowserLayout(design, p), p, layoutWatermarkText);
    if (warnings.length && !mustBeClear) return;
    const out = printed(design, p);
    check(
      out?.inkPairs?.some((pair) => pair.includes(first) && pair.includes(second)),
      label,
    );
  };
  a.x = 0.5003;
  b.x = 0.5207;
  checked(shapes, squarePhoto, "a0", "a2", "gap between rounded lines", true);
  a.x = b.x = 0.5;
  delete a.shapeOptions;
  delete b.shapeOptions;
  b.rotation = 90;
  checked(shapes, squarePhoto, "a0", "a2", "implicit lines");
  a.shapeOptions = { kind: "frame", width: 200, height: 100, strokeWidth: 3 };
  b.shapeOptions = { kind: "line", width: 120, height: 2 };
  checked(shapes, squarePhoto, "a0", "a2", "frame and line");
  delete a.shapeOptions;
  delete b.shapeOptions;
  Object.assign(a, {
    source: "vectorMark",
    markOptions: {
      width: 200,
      height: 200,
      primitives: [{ type: "line", x1: 100, y1: 0, x2: 100, y2: 100, strokeWidth: 20 }],
    },
  });
  Object.assign(b, {
    source: "custom",
    customValue: "I",
    x: 0.61,
    rotation: 0,
    fontFamily: "Inter",
    fontSize: 24,
    fontWeight: 700,
  });
  checked(shapes, squarePhoto, "a0", "a2", "vector stroke outside the design box");
  // Do not rely on a fixed browser padding for native text. The pair must
  // remain eligible for native checking after an edit changes run advances.
  captions.frame.canvasRatio = 3.45;
  const inter = builtinFonts.find((f) => f.family === "Inter").value;
  for (const [i, l] of captions.layers.entries())
    Object.assign(l, {
      fontFamily: inter,
      fontSize: 120,
      fontWeight: 700,
      letterSpacing: 0,
      customValue: ["T. ".repeat(10) + "T", "WAVE", "WATER", "MARK"][i],
      textOptions: { maxWidth: 164 },
    });
  const [leftWidth, rightWidth] = captions.layers.map((l) => layoutWatermarkText(l, l.customValue).width);
  const span = calculateGeometry(photo, captions).width;
  captions.layers[0].x = 0.5 - (rightWidth + 6) / (2 * span);
  captions.layers[1].x = 0.5 + (leftWidth + 6) / (2 * span);
  checked(captions, photo, "0", "1", "near text pair was omitted", true);
  if (errors.length) throw Error(errors.join(" / "));
  return { inter: true, leading: true, outlines: true, dotClearance: true };
})();
