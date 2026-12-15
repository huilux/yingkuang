(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { mockIPC, clearMocks } = await import("/node_modules/@tauri-apps/api/mocks.js");
  const resource = (name) =>
    performance.getEntriesByType("resource").find((entry) => entry.name.includes(`/deps/${name}.js?`)).name;
  const { default: React } = await import(resource("react"));
  const {
    default: { createRoot },
  } = await import(resource("react-dom_client"));
  const keys = ["yingkuang-session-v2", "yingkuang-ui-preferences-v1"];
  const saved = keys.map((key) => localStorage.getItem(key));
  const photos = ["a", "b"].map((id) => ({
    id,
    path: id + ".jpg",
    fileName: id + ".jpg",
    width: 853,
    height: 1280,
    metadata: {},
    thumbnailDataUrl: "/demo.jpg",
    megapixels: 1,
  }));
  localStorage.setItem(
    keys[0],
    JSON.stringify({ paths: ["a.jpg"], activePath: "a.jpg", checkedPaths: ["a.jpg"] }),
  );
  localStorage.setItem(
    keys[1],
    JSON.stringify({
      version: 1,
      textScale: 1.3,
      libraryWidth: 240,
      inspectorWidth: 332,
      libraryVisible: false,
      inspectorVisible: true,
    }),
  );
  mockIPC(
    (command, args) => {
      if (command === "plugin:dialog|open") return ["b.jpg"];
      if (command === "inspect_images_resilient")
        return { items: photos.filter((p) => args.paths.includes(p.path)), failures: [] };
      if (command === "load_editor_photo") return "/demo.jpg";
      if (command === "list_fonts") return { fonts: [], errors: [] };
    },
    { shouldMockEvents: true },
  );
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;inset:0;z-index:2500";
  document.body.append(host);
  const root = createRoot(host);
  const q = (selector) => host.querySelector(selector);
  const press = async (node, key, options = {}) => {
    node.focus();
    node.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options }));
    await t.frame();
  };
  const stored = () => JSON.parse(localStorage.getItem(keys[0]));
  try {
    const { default: App } = await import(`/src/App.tsx?focus=${Date.now()}`);
    root.render(React.createElement(App));
    await t.waitFor(() => q(".design-canvas") && !q('[aria-label="项目管理"]').disabled, "Single editor missing");
    t.assert(
      q(".filmstrip-body").hidden && q('[aria-label="展开胶片栏"]'),
      "Single photo reserves an empty strip",
    );
    const warnings = q(".canvas-metadata-status");
    t.assert(warnings && !q(".design-canvas").contains(warnings), "No-EXIF notices obscure the photo");
    warnings.querySelector("summary").click();
    await t.frame();
    warnings.querySelector("button").click();
    await t.frame();
    t.assert(q(".layer-row.selected") && q(".watermark-inspector"), "Missing value did not locate its layer");
    q(".library-import-actions button").click();
    await t.waitFor(
      () => q(".photo-row") && stored().paths.length === 2 && !q(".filmstrip-body").hidden,
      "Adding a second photo did not restore filmstrip",
    );
    const before = JSON.stringify(stored().documentsByPath);
    const separator = q(".divider-inspectorWidth");
    await press(separator, "ArrowLeft", { shiftKey: true });
    t.assert(q(".inspector-panel").offsetWidth === 352, "Keyboard did not resize inspector");
    const strip = q(".divider-filmstripHeight"),
      height = q(".filmstrip-body").offsetHeight;
    await press(strip, "ArrowUp");
    t.assert(q(".filmstrip-body").offsetHeight === height + 4, "Photo strip resize did not persist");
    const canvas = q(".design-canvas"),
      ctx = await t.context(host);
    // Native WebKit sends the next key to <body> after clicking empty chrome.
    // A global command must work, but a layer command must not edit anything.
    const bodyKey = async (key, options = {}) => {
      document.activeElement?.blur();
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options }));
      await t.frame();
    };
    const idleScale = ctx.world.scaleX();
    await bodyKey("f");
    await t.waitFor(() => q(".is-focused") && ctx.world.scaleX() > idleScale, "Empty chrome lost auto-fit or F");
    await press(canvas, "Escape");
    await t.waitFor(() => !q(".is-focused"), "Escape from empty canvas could not leave focus mode");
    await bodyKey("e", { ctrlKey: true });
    await t.waitFor(() => q(".export-dialog"), "No focus target for export shortcut");
    await press(q("[data-export-close]"), "f");
    t.assert(!q(".is-focused"), "A modal leaked the workspace shortcut");
    await press(q("[data-export-close]"), "Escape");
    await t.waitFor(() => !q(".export-dialog"), "Could not dismiss export");
    await t.frame();
    await t.zoom(ctx, 170);
    await t.frame();
    const center = () =>
      ctx.world
        .getAbsoluteTransform()
        .copy()
        .invert()
        .point({ x: ctx.stage.width() / 2, y: ctx.stage.height() / 2 });
    const view = center(),
      scale = ctx.world.scaleX(),
      originalHeight = canvas.clientHeight;
    await press(canvas, "f");
    await t.frame();
    t.assert(
      canvas.clientHeight > originalHeight &&
        q(".inspector-panel") &&
        !q(".filmstrip-toolbar").getClientRects().length,
      "Focus mode did not free vertical space",
    );
    t.near(ctx.world.scaleX(), scale, "Focus mode reset zoom", 0.0001);
    await press(canvas, "f");
    await t.frame();
    t.near(canvas.clientHeight, originalHeight, "Focus mode did not restore strip height");
    t.near(center().x, view.x, "Focus mode lost horizontal point");
    t.near(center().y, view.y, "Focus mode lost vertical point");
    const selected = q(".layer-main");
    selected.click();
    await t.frame();
    await bodyKey("a", { ctrlKey: true });
    await bodyKey("Delete");
    t.assert(q(".layer-row.selected") && !q('[aria-label="撤销"]:enabled'), "Empty chrome edited a watermark");
    const field = q(".metadata-value-field input") ?? q(".selected-layer-panel textarea");
    await press(field, "f");
    t.assert(!q(".is-focused"), "Typing F toggled workspace");
    await press(canvas, "f", { isComposing: true });
    t.assert(!q(".is-focused"), "IME shortcut toggled workspace");
    t.assert(JSON.stringify(stored().documentsByPath) === before, "Workspace changes wrote to the document");
    return { singleAndMany: true, metadataOutsideCanvas: true, keyboardResize: true, focusRoundTrip: true,
      windowShortcuts: true, modalAndBackgroundGuard: true };
  } finally {
    root.unmount();
    host.remove();
    clearMocks();
    keys.forEach((key, i) =>
      saved[i] === null ? localStorage.removeItem(key) : localStorage.setItem(key, saved[i]),
    );
  }
})();
