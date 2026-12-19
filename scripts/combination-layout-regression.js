// Exercise partial and whole selections with real WebKit font metrics. Some
// placements intentionally collide, but a blocked export cannot excuse drift.
(async () => {
  const { builtInTemplates, templateLayoutFor, calculateGeometry, layerPosition, resolveLayerText } =
    await import("/src/editor-model.ts");
  const { resolveBrowserLayout: render, measureBrowserLayers: measure } =
    await import("/src/browser-layout.ts");
  const {
    editableLayout: edit,
    commitArrangement,
    releaseLayoutRules,
    layoutIssues,
  } = await import("/src/document-layout.ts");
  const { arrangeSelection, moveSelection } = await import("/src/selection-model.ts");
  const { prepareExportDocument } = await import("/src/browser-export-text.ts");
  const { ensureFontsLoaded, builtinFonts } = await import("/src/font-library.ts");
  const { isVisible } = await import("/src/canvas-camera.ts");
  const { isGraphicSource } = await import("/src/layer-graphics.ts");
  const { layoutWatermarkText } = await import("/src/watermark-text.ts");
  const templates = builtInTemplates();
  await ensureFontsLoaded(builtinFonts.map((f) => f.value));
  await document.fonts.ready;
  const normal = {
    make: "SONY",
    model: "ILCE-7M4",
    camera: "ILCE-7M4",
    iso: "ISO125",
    focalLength: "60mm",
    aperture: "f/5.6",
    shutter: "1/60s",
    capturedAt: "2026:12:17 16:38:52",
    exposureBias: "-1.33EV",
    lens: "FE 50mm F1.4 GM",
  };
  const body = {
    ...normal,
    make: "OM DIGITAL SOLUTIONS",
    model: "OM-1MarkII",
    camera: "OM-1MarkII",
    focalLength: "500mm",
    aperture: "f/5.6",
    shutter: "1/32000s",
    iso: "ISO51200",
  };
  const square = {
    id: "a",
    width: 1280,
    height: 1280,
    path: "demo.jpg",
    fileName: "demo.jpg",
    metadata: body,
  };
  const result = { cases: 0, allowed: 0, blocked: 0 };
  const copy = structuredClone;
  for (const [key, width, height, metadata] of [
    ["wide", 1920, 1280, normal],
    ["square", 1280, 1280, body],
    ["portrait", 850, 1280, normal],
  ]) {
    const p = { ...square, width, height, metadata };
    for (const t of templates) {
      const src = templateLayoutFor(t, p);
      const base = render(src, p),
        editable = edit(src, base),
        g = calculateGeometry(p, base);
      const groups = {};
      for (const l of base.layers) if (l.groupId) (groups[l.groupId] ??= []).push(l.id);
      const visible = (l) =>
        isVisible(l, base.regions) && (isGraphicSource(l.source) || !!resolveLayerText(l, p).trim());
      const accum = Object.values(groups);
      const sets = Object.entries(groups);
      for (const [gname, ids] of Object.entries(groups)) {
        if (ids.length > 2)
          for (let i = 0; i < ids.length - 1; i++) sets.push([gname + "-" + i, ids.slice(i, i + 2)]);
      }
      for (let i = 0; i < accum.length; i++)
        for (let j = 0; j < i; j++) sets.push(["mix" + i + j, accum[j].concat(accum[i])]);
      function compare(d, op, ids) {
        const a = render(d, p),
          b = edit(d, a);
        result.cases++;
        const blocked = layoutIssues(a, p, layoutWatermarkText).length > 0;
        if (blocked && op === "original") throw Error(t.id + " blocked at baseline " + key);
        const frozen = blocked ? render(b, p) : prepareExportDocument(b, p);
        if (blocked) result.blocked++;
        else result.allowed++;
        let diff = 0,
          nd = 0;
        for (const [i, l] of a.layers.entries()) {
          if (!visible(l)) continue;
          const coord = layerPosition(l, g),
            to = layerPosition(frozen.layers[i], g),
            origin = layerPosition(base.layers[i], g);
          diff = Math.max(diff, Math.hypot(coord.x - to.x, coord.y - to.y));
          if (op.startsWith("right+"))
            nd = Math.max(
              nd,
              Math.abs(coord.x - origin.x - (ids.includes(l.id) ? 1 : 0)),
              Math.abs(coord.y - origin.y),
            );
        }
        if (diff > 0.01) throw Error([t.id, key, op, ids, "position drift", diff].join(" / "));
        if (nd > 0.01) throw Error([t.id, key, op, ids, "nudge error", nd].join(" / "));
      }
      compare(src, "original", []);
      // Entering a group exposes individual members, even if its whole
      // selection is stable. A move on one axis cannot change the other.
      for (const l of base.layers.filter((l) => visible(l) && !l.locked)) {
        const d = copy(editable);
        const patches = moveSelection([l], g, { x: 1, y: 0 });
        releaseLayoutRules(d, patches, g, base, (doc) => render(doc, p));
        Object.assign(
          d.layers.find((item) => item.id === l.id),
          patches[0].patch,
        );
        compare(d, "right+1/single", [l.id]);
      }
      for (const [name, ids] of sets) {
        const layers = base.layers.filter((l) => ids.includes(l.id));
        if (layers.some((l) => !visible(l))) continue;
        const size = measure(base, p, ids);
        for (const [action, ref] of [
          ["left", "photo"],
          ["right", "photo"],
          ["center-x", "photo"],
          ["bottom", "canvas"],
          ["center-y", "photo"],
          ["top", "selection"],
          ["left", "selection"],
          ["center-x", "selection"],
        ]) {
          const d = copy(editable),
            patches = arrangeSelection(action, ref, size, layers, g, base.regions);
          if (!patches.length) continue;
          commitArrangement(d, patches, action, ref, g, base, (doc) => render(doc, p));
          compare(d, action + "@" + ref + "/" + name, ids);
        }
        const d = copy(editable),
          patches = moveSelection(layers, g, { x: 1, y: 0 });
        releaseLayoutRules(d, patches, g, base, (doc) => render(doc, p));
        for (const v of patches)
          Object.assign(
            d.layers.find((l) => l.id === v.id),
            v.patch,
          );
        compare(d, "right+1/" + name, ids);
      }
    }
    window.webkit.messageHandlers.regression.postMessage(
      JSON.stringify({ progress: "cases " + result.cases }),
    );
  }
  if (result.cases < 6000 || result.allowed < 3000)
    throw Error("Incomplete combination coverage " + JSON.stringify(result));
  return result;
})();
