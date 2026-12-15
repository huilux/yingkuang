// A grid is a second view of the same edit session, not a copy or live batch.
(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const { mockIPC, clearMocks } = await import("/node_modules/@tauri-apps/api/mocks.js");
  const url = (name) =>
    performance.getEntriesByType("resource").find((r) => r.name.includes("/deps/" + name + ".js?")).name;
  const { default: React } = await import(url("react"));
  const {
    default: { createRoot },
  } = await import(url("react-dom_client"));
  const keys = ["yingkuang-session-v2", "yingkuang-ui-preferences-v1"];
  const originals = keys.map((key) => localStorage.getItem(key));
  const photos = Array.from({ length: 360 }, (_, i) => ({
    id: "grid-" + i,
    path: "/collection/" + i + ".jpg",
    fileName:
      (i === 1 ? "North-coast-afternoon-session-" : "") + "Scene-" + String(i).padStart(3, "0") + ".jpg",
    width: [6000, 4000, 2700, 8400][i % 4],
    height: [4000, 6000, 2700, 3200][i % 4],
    thumbnailDataUrl: "/demo.jpg",
    megapixels: 12,
    metadata: {
      camera: "A very long camera name for the inspector",
      iso: "ISO 400",
      aperture: "f/2.8",
      shutter: "1/1000s",
      focalLength: "100mm",
    },
  }));
  const paths = photos.map((photo) => photo.path);
  localStorage.setItem(keys[0], JSON.stringify({ paths, activePath: paths[0], checkedPaths: [paths[0]] }));
  localStorage.setItem(
    keys[1],
    JSON.stringify({
      version: 1,
      textScale: 1.3,
      libraryVisible: false,
      inspectorVisible: true,
      libraryWidth: 240,
      inspectorWidth: 332,
    }),
  );
  let fullLoads = 0;
  mockIPC(
    (name, args) => {
      if (name === "inspect_images_resilient")
        return { items: photos.filter((p) => args.paths.includes(p.path)), failures: [] };
      if (name === "load_editor_photo") {
        fullLoads++;
        return "/demo.jpg";
      }
      if (name === "list_fonts") return { fonts: [], errors: [] };
    },
    { shouldMockEvents: true },
  );
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;inset:0;z-index:2500";
  document.body.append(host);
  const root = createRoot(host);
  const q = (selector) => host.querySelector(selector);
  const all = (selector) => [...host.querySelectorAll(selector)];
  const session = () => JSON.parse(localStorage.getItem(keys[0]));
  const press = async (node, key, extra = {}) => {
    node.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...extra }));
    await t.frame();
  };
  try {
    const { default: App } = await import("/src/App.tsx?overview=" + Date.now());
    root.render(React.createElement(App));
    await t.waitFor(
      () =>
        q(".design-canvas") &&
        fullLoads &&
        !q('[aria-label="项目管理"]').disabled &&
        session().documentsByPath,
      "Gallery batch not ready",
      16000,
    );
    const original = JSON.stringify(session().documentsByPath);
    const row = (id) => q(`[data-photo-id="grid-${id}"] .photo-open-button`);
    function checkMixedStrip() {
      const images = [0, 1, 2, 3].map(i => row(i).querySelector("img").getBoundingClientRect());
      const gap = images[1].left - images[0].right;
      t.assert(gap >= 8 && gap <= 24, "Portrait left an oversized gap in the filmstrip: " + gap);
      images.forEach((image, i) => {
        t.near(image.width, image.height * photos[i].width / photos[i].height, "Thumbnail ratio changed", 2);
        t.near(image.top, images[0].top, "Mixed images are misaligned", 1);
        t.near(image.height, images[0].height, "Mixed thumbnails have unequal heights", 1);
        if (i) t.near(image.left - images[i - 1].right, gap, "Uneven gap in the filmstrip", 1);
      });
    }
    checkMixedStrip();
    const serial = row(1).querySelector(".filename-number");
    const caption = row(1).querySelector(".photo-row-copy");
    t.assert(
      serial.textContent === "001.jpg" &&
        serial.getBoundingClientRect().right <= caption.getBoundingClientRect().right + 1,
      "A long filename hid the shot number",
    );
    const short = row(0).querySelector(".filename-stem");
    t.assert(short.scrollWidth <= short.clientWidth + 1, "Large interface text clipped a short filename");
    const divider = q('[aria-label="胶片栏高度"]');
    const compactWidth = row(1).offsetWidth;
    await press(divider, "End");
    await t.waitFor(
      () => row(1).offsetWidth > compactWidth,
      "Taller filmstrip did not increase thumbnail width",
    );
    checkMixedStrip();
    row(0).focus();
    await press(row(0), "End");
    await t.waitFor(
      () => row(359) === document.activeElement,
      "Last virtual thumbnail unreachable after resizing",
    );
    await press(row(359), " ");
    await t.waitFor(() => session().checkedPaths.length === 2, "Filmstrip Space did not check photo");
    await press(row(359), "ArrowLeft", { shiftKey: true });
    await press(row(358), "ArrowLeft", { shiftKey: true });
    await t.waitFor(
      () => session().checkedPaths.length === 4,
      "Shift + Left did not extend filmstrip selection",
    );
    await press(row(357), "ArrowRight", { shiftKey: true });
    await t.waitFor(
      () => session().checkedPaths.length === 3 && !session().checkedPaths.includes(paths[357]),
      "Reversing a range erased prior marks",
    );
    await press(row(358), "ArrowRight", { shiftKey: true });
    await press(row(359), " ");
    await press(row(359), "Home");
    await t.waitFor(
      () => row(0) === document.activeElement && session().checkedPaths.length === 1,
      "Keyboard return lost focus or marks",
    );
    await press(row(0), "End", { shiftKey: true });
    await t.waitFor(
      () => row(359) === document.activeElement && session().checkedPaths.length === 360,
      "Shift + End did not span the unmounted rows",
    );
    await press(row(359), "Home", { shiftKey: true });
    await t.waitFor(
      () => row(0) === document.activeElement && session().checkedPaths.length === 1,
      "Shrinking a range across unmounted rows failed",
    );
    row(1).dispatchEvent(new MouseEvent("click", { ctrlKey: true, bubbles: true }));
    await t.waitFor(
      () => session().checkedPaths.length === 2 && session().activePath === paths[0],
      "Ctrl-click on a thumbnail changed the edit target",
    );
    row(1).dispatchEvent(new MouseEvent("click", { metaKey: true, bubbles: true }));
    await t.waitFor(() => session().checkedPaths.length === 1, "Command-click failed to unmark a thumbnail");
    divider.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await t.waitFor(() => row(1).offsetWidth === compactWidth, "Filmstrip width reset failed");
    const canvas = q(".design-canvas");
    const ctx = await t.context(host);
    await t.zoom(ctx, 163);
    await t.frame();
    const scale = ctx.world.scaleX();
    canvas.focus();
    await press(canvas, "g", { isComposing: true });
    t.assert(!q(".photo-grid"), "IME opened grid");
    await press(canvas, "g");
    await t.waitFor(() => q(".grid-cell"), "No grid cells");
    const viewport = () => q(".grid-viewport");
    t.assert(document.activeElement === viewport(), "Keyboard focus did not enter grid");
    t.assert(all(".grid-cell").length < 100, "All images mounted in a large grid");
    await press(viewport(), "Escape");
    await t.waitFor(() => !q(".photo-grid"), "Escape did not return to editor");
    await t.frame();
    t.near(ctx.world.scaleX(), scale, "Grid round-trip reset the manual zoom", 0.001);
    q('[aria-label="照片总览"]').click();
    await t.waitFor(() => q(".grid-cell"), "Grid button failed");
    viewport().scrollTop = 1650;
    await t.frame();
    const scroll = viewport().scrollTop;
    const area = viewport().getBoundingClientRect();
    const target = all(".grid-cell").find((cell) => {
      const rect = cell.getBoundingClientRect();
      return rect.top >= area.top + 12 && rect.bottom < area.bottom - 12;
    });
    const name = target.getAttribute("aria-label");
    const y = target.getBoundingClientRect().top;
    // Checking a thumbnail leaves the editing target above the viewport.
    // Reopening must keep the browsed rows even in that case.
    target.querySelector(".grid-check").click();
    await press(viewport(), "Escape");
    q('[aria-label="照片总览"]').click();
    await t.waitFor(() => q(".grid-cell"), "Checked grid did not reopen");
    await t.frame();
    t.near(viewport().scrollTop, scroll, "Reopening after a check lost the browsed rows");
    await press(viewport(), "Home");
    t.near(viewport().scrollTop, 0, "Home left the already active first photo offscreen");
    viewport().scrollTop = scroll;
    await t.frame();
    const checked = all(".grid-cell").find(cell => cell.getAttribute("aria-label") === name);
    t.assert(checked?.getAttribute("aria-selected") === "true", "Checked photo lost its mark");
    checked.querySelector(".grid-check").click();
    await t.frame();
    checked.click();
    await t.frame();
    checked.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await t.waitFor(() => !viewport() && q(".design-canvas"), "Double click did not open the editor");
    await press(q(".design-canvas"), "g");
    const reopened = q(".grid-cell[aria-current=true]");
    t.assert(reopened?.getAttribute("aria-label") === name, "Reopening selected a different photo");
    t.near(viewport().scrollTop, scroll, "Reopening moved the overview");
    t.near(reopened.getBoundingClientRect().top, y, "Selected photo changed rows on screen");
    await press(viewport(), "Enter");
    await press(q(".design-canvas"), "End");
    q('[aria-label="照片总览"]').click();
    await t.waitFor(() => q(".grid-cell[aria-current=true]")?.textContent.includes("359"),
      "Editing another photo lost the current item");
    const last = q(".grid-cell[aria-current=true]").getBoundingClientRect();
    t.assert(last.top >= area.top - 1 && last.bottom <= area.bottom + 1,
      "Restored scroll hid a new photo selected outside the overview");
    viewport().scrollTop = scroll;
    await t.frame();
    await press(viewport(), "End");
    t.near(viewport().scrollTop, viewport().scrollHeight - viewport().clientHeight,
      "End left the already active last photo offscreen", 1);
    await press(viewport(), "Home");
    // Enter before the adjacent-row scroll finishes. Reopening should use
    // the final keyboard target instead of an intermediate animation frame.
    for (let step = 0; step < 8; step++) {
      const nextRow = q(".grid-cell[aria-current=true]").closest('[role="row"]').nextElementSibling;
      const beyond = nextRow.getBoundingClientRect().bottom > area.bottom;
      await press(viewport(), "ArrowDown");
      if (beyond) break;
    }
    await press(viewport(), "Enter");
    await press(q(".design-canvas"), "g");
    const settled = q(".grid-cell[aria-current=true]").getBoundingClientRect();
    t.assert(settled.top >= area.top - 1 && settled.bottom <= area.bottom + 1,
      "Fast Enter retained an incomplete keyboard scroll");
    await press(viewport(), "Home");
    const loads = fullLoads;
    await press(viewport(), "End");
    await t.waitFor(
      () => q(".grid-cell[aria-current=true]")?.textContent.includes("359"),
      "End did not activate last item",
    );
    await t.frame();
    const box = q(".grid-cell[aria-current=true]").getBoundingClientRect(),
      bounds = viewport().getBoundingClientRect();
    t.assert(
      box.bottom <= bounds.bottom + 1 && box.top >= bounds.top - 1,
      "Last cell not scrolled into view",
    );
    await press(viewport(), " ");
    await t.waitFor(() => session().checkedPaths?.length === 2, "Space did not check current photo");
    await press(viewport(), "ArrowLeft", { shiftKey: true });
    await t.waitFor(() => session().checkedPaths?.length === 3, "Grid Shift selection did not expand");
    await press(viewport(), "ArrowRight", { shiftKey: true });
    await t.waitFor(
      () => session().checkedPaths?.length === 2 && session().checkedPaths.includes(paths[0]),
      "Reversing grid selection lost another check",
    );
    await press(viewport(), "ArrowLeft");
    await press(viewport(), "ArrowUp");
    await press(viewport(), "ArrowDown");
    t.assert(fullLoads === loads, "Grid browsing loaded full-size editing photos");
    const gridSize = q('[aria-label="总览缩略图高度"]');
    t.change(gridSize, 124);
    await t.frame();
    t.assert(viewport().scrollWidth <= viewport().clientWidth + 1, "Resized grid overflows");
    await press(viewport(), "f", { ctrlKey: true });
    const input = q(".grid-search input");
    t.assert(input === document.activeElement, "Find did not focus the grid search");
    t.change(input, "Scene-012");
    await t.frame();
    t.assert(
      all(".grid-cell").length === 1 && q(".outside-filter"),
      "Search changed the current edit or showed the wrong subset",
    );
    await press(input, "a", { ctrlKey: true });
    await press(input, "Enter");
    await press(viewport(), "a", { metaKey: true });
    await press(viewport(), "Delete");
    await t.waitFor(
      () => session().checkedPaths?.length === 3 && session().activePath === paths[12],
      "Grid shortcuts lost hidden photos",
    );
    t.assert(
      q(".photo-selection-summary").textContent.includes("筛选外 2"),
      "Hidden selection count missing",
    );
    await press(viewport(), "Enter");
    await t.waitFor(() => q(".design-canvas") && !q(".photo-grid"), "Enter did not activate editor");
    t.assert(q(".project-title").textContent.includes("012"), "Wrong edit photo");
    await press(q(".design-canvas"), "i");
    t.assert(q(".shot-details")?.textContent.includes("100mm"), "Photo info not available");
    q("#tab-watermark").click();
    await t.frame();
    t.assert(
      q(".watermark-inspector") && q(".tool-rail [aria-selected=true]"),
      "Dock did not reopen correct properties",
    );
    t.assert(JSON.stringify(session().documentsByPath) === original, "Browsing modified authored layers");
    t.assert(q('[aria-label="撤销"]').disabled, "Selection changes entered edit history");
    return {
      photos: 360,
      virtual: true,
      restoredScroll: true,
      keyboard: true,
      hiddenSelection: true,
      manualZoom: true,
      filmstripResize: true,
      filenameNumber: true,
      keyboardRange: true,
      noExtraFullLoads: true,
    };
  } finally {
    root.unmount();
    host.remove();
    clearMocks();
    keys.forEach((key, i) =>
      originals[i] === null ? localStorage.removeItem(key) : localStorage.setItem(key, originals[i]),
    );
  }
})();
