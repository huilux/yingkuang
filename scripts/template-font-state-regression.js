// Restore a saved, distributed watermark while its bundled face is unavailable.
// Font readiness changes the measured positions, but is not an authored edit.
(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { mockIPC, clearMocks } = await import("/node_modules/@tauri-apps/api/mocks.js");
  const url = (name) =>
    performance.getEntriesByType("resource").find((r) => r.name.includes("/deps/" + name + ".js?")).name;
  const { default: React } = await import(url("react"));
  const {
    default: { createRoot },
  } = await import(url("react-dom_client"));
  const { builtInTemplates } = await import("/src/builtin-template-catalog.ts");
  const { ensureFontsLoaded, fontsChangedEvent } = await import("/src/font-library.ts");
  const { resolveBrowserLayout } = await import("/src/browser-layout.ts");
  const {calculateGeometry,layerPosition}=await import("/src/editor-model.ts");
  const { sameLayoutValue } = await import("/src/template-layout.ts");
  const photo = {
    id: "previous",
    path: "/fixtures/previous.jpg",
    fileName: "previous.jpg",
    width: 1920,
    height: 1280,
    megapixels: 2.46,
    thumbnailDataUrl: "/demo.jpg",
    metadata: {
      focalLength: "35mm",
      aperture: "f/2.8",
      shutter: "1/500s",
      iso: "ISO200",
      capturedAt: "2026:10:08 16:03:22",
    },
  };
  const template = builtInTemplates().find((item) => item.id === "solid-white");
  const layout = template.layouts.landscape;
  await ensureFontsLoaded(layout.layers.map((layer) => layer.fontFamily));
  await document.fonts.ready;
  const expected = resolveBrowserLayout(layout, photo);
  const held = [...document.fonts].filter((face) => face.family.includes("Yingkuang Space Mono"));
  const spare = held.map((_,i)=>new FontFace("Font state fixture "+i, 'local("unused fixture")'));
  t.assert(held.length, "Missing bundled font fixture");
  const keys = ["yingkuang-session-v2", "yingkuang-templates-v3", "yingkuang-ui-preferences-v1"];
  const saved = keys.map((key) => [key, localStorage.getItem(key)]);
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;inset:0;z-index:2500";
  document.body.append(host);
  const root = createRoot(host);
  const restoreFaces = () => {
    for (const face of spare) document.fonts.delete(face);
    for (const face of held) if (!document.fonts.has(face)) document.fonts.add(face);
    window.dispatchEvent(new Event(fontsChangedEvent));
  };
  try {
    for (const [key] of saved) localStorage.removeItem(key);
    localStorage.setItem(
      keys[0],
      JSON.stringify({
        paths: [photo.path],
        activePath: photo.path,
        checkedPaths: [photo.path],
        documentsByPath: { [photo.path]: expected },
        templateIdsByPath: { [photo.path]: template.id },
      }),
    );
    mockIPC(
      (command) => {
        if (command === "inspect_images_resilient") return { items: [photo], failures: [] };
        if (command === "load_editor_photo") return "/demo.jpg";
        if (command === "list_fonts") return { fonts: [], errors: [] };
      },
      { shouldMockEvents: true },
    );
    const { default: App } = await import("/src/App.tsx?font-reflow=" + Date.now());
    for (const face of held) document.fonts.delete(face);
    const fallback = resolveBrowserLayout(layout, photo);
    t.assert(!sameLayoutValue(expected, fallback), "Holding the font did not change text widths");
    // Restore a different set of faces with the same count. A count check
    // alone cannot detect the subsequent swap back to the requested font.
    for (const face of spare) document.fonts.add(face);
    t.assert(sameLayoutValue(fallback,resolveBrowserLayout(layout,photo)), "An unrelated face changed the fallback");
    root.render(React.createElement(App));
    const current = () => JSON.parse(localStorage.getItem(keys[0]))?.documentsByPath?.[photo.path];
    const state = () => host.querySelector(".template-photo-state")?.textContent;
    // The legacy snapshot is fixed. Only the actual canvas should change as
    // the font becomes ready. Compare every visible center in world units.
    const ctx=await t.context(host);
    const matchesCanvas=(doc)=>{
      const geometry=calculateGeometry(photo,doc);
      return doc.layers.filter(l=>l.visible).every(l=>{
        const node=ctx.world.findOne("#"+l.id);
        const pos=layerPosition(l,geometry);
        return node&&Math.hypot(node.x()-pos.x,node.y()-pos.y)<.001;
      });
    };
    await t.waitFor(
      () => state() && matchesCanvas(fallback),
      "Restored layout did not use the available metrics",
    );
    t.assert(sameLayoutValue(current(),expected),"Fallback positions overwrote the saved layout");
    const count = document.fonts.size;
    restoreFaces();
    t.assert(document.fonts.size===count && sameLayoutValue(expected,resolveBrowserLayout(layout,photo)),
      "Replacing an equal number of faces kept stale fallback metrics");
    await t.waitFor(
      () => matchesCanvas(expected) && sameLayoutValue(current(), expected),
      "Restored watermark did not pick up the real font",
    );
    await t.frame();
    t.assert(
      state() === "当前模板",
      "Restored, untouched layout incorrectly labelled adjusted after font readiness",
    );
    t.assert(host.querySelector('[aria-label="撤销"]').disabled, "Font loading created history");
    return {
      deferredFont: true,
      measuredPositionsChanged: true,
      untouchedTemplate: true,
      historyUnchanged: true,
    };
  } finally {
    root.unmount();
    host.remove();
    restoreFaces();
    clearMocks();
    for (const [key, value] of saved)
      value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value);
  }
})();
