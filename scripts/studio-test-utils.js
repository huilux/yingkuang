import * as t from "/scripts/konva-test-utils.js";
import { mockIPC, clearMocks } from "/node_modules/@tauri-apps/api/mocks.js";

export async function studioFixture(count = 4, options = {}) {
  const url = (name) =>
    performance.getEntriesByType("resource").find((r) => r.name.includes("/deps/" + name + ".js?")).name;
  const { default: React } = await import(url("react"));
  const {
    default: { createRoot },
  } = await import(url("react-dom_client"));
  const keys = ["yingkuang-session-v2", "yingkuang-ui-preferences-v1", "yingkuang-templates-v3"];
  const before = keys.map((key) => [key, localStorage.getItem(key)]);
  const records = Array.from({ length: count }, (_, index) => ({
    id: "proof-" + index,
    fileName: "Photo-" + index + ".jpg",
    path: "/fixtures/Photo-" + index + ".jpg",
    width: index % 2 === 0 ? 1920 : 800,
    height: 1280,
    megapixels: 2.45,
    thumbnailDataUrl: "/demo.jpg",
    sourceRevision: "version-" + index,
    metadata:
      index === 2
        ? {}
        : {
            camera: "Example Camera",
            lens: "Example 35mm",
            focalLength: "35mm",
            focalLength35mm: "52mm",
            shutter: "1/500s",
            aperture: "f/2.8",
            iso: "ISO200",
            exposureBias: "-0.6666667 EV",
            whiteBalance: "auto white balance",
            "exif:ExposureBiasValue": "-0.6666667 EV",
            "exif:LensModel": "Example 35mm",
          },
  }));
  const paths = records.map((p) => p.path);
  for (const key of keys) localStorage.removeItem(key);
  localStorage.setItem(
    keys[0],
    JSON.stringify({
      paths,
      activePath: paths[0],
      checkedPaths: paths,
      templateIdsByPath: Object.fromEntries(paths.map((path) => [path, "solid-white"])),
      exportSettings: { directory: "/fixtures/out", range: "all", format: "jpeg", quality: 92 },
    }),
  );
  localStorage.setItem(
    keys[1],
    JSON.stringify({
      version: 1,
      libraryWidth: 240,
      inspectorWidth: 332,
      libraryVisible: false,
      inspectorVisible: true,
      textScale: 1.3,
    }),
  );
  const preflights = [],
    previews = [],
    exports = [];
  mockIPC(
    (name, args) => {
      if (name === "inspect_images_resilient")
        return { items: records.filter((photo) => args.paths.includes(photo.path)), failures: [] };
      if (name === "load_editor_photo") return "/demo.jpg";
      if (name === "list_fonts") return { fonts: [], errors: [] };
      if (name === "preflight_export") {
        preflights.push(structuredClone(args.request));
        const failure = options.preflight?.(args.request, preflights.length);
        return {
          ready: !failure,
          total: args.request.items.length,
          errors: failure ? [failure] : [],
          warnings: [],
        };
      }
      if (name === "preview_jpeg")
        return {
          beforeDataUrl: "/demo.jpg",
          dataUrl: "/demo.jpg",
          quality: args.request.settings.quality,
          bytes: 129000,
          width: 1920,
          height: 1280,
        };
      if (name === "preview_contact_sheet") {
        previews.push(structuredClone(args.request));
        return "/demo.jpg";
      }
      if (name === "export_images") {
        exports.push(structuredClone(args.request));
        return {
          total: args.request.items.length,
          succeeded: args.request.items.length,
          failed: 0,
          skipped: 0,
          cancelled: false,
          elapsedMs: 4,
          outputDirectory: "/fixtures/out",
          failures: [],
          warnings: [],
        };
      }
    },
    { shouldMockEvents: true },
  );
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;inset:0;z-index:2900";
  document.body.append(host);
  const q = (s) => host.querySelector(s),
    all = (s) => [...host.querySelectorAll(s)];
  const stored = () => JSON.parse(localStorage.getItem(keys[0]));
  const button = (text, scope = host) =>
    [...scope.querySelectorAll("button")].find((b) => b.textContent.trim() === text);
  const press = async (node, key, options = {}) => {
    t.assert(node, "Missing focus target for " + key);
    node.focus();
    for (const event of ["keydown", "keyup"])
      node.dispatchEvent(new KeyboardEvent(event, { bubbles: true, cancelable: true, key, ...options }));
    await t.frame();
  };
  const click = async (node) => {
    t.assert(node, "Missing control");
    node.click();
    await t.frame();
  };
  let root = createRoot(host);
  const cleanup = () => {
    root.unmount();
    host.remove();
    clearMocks();
    for (const [key, value] of before)
      value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value);
  };
  async function mount() {
    const { default: App } = await import(/* @vite-ignore */ "/src/App.tsx?studio=" + Date.now());
    root.render(React.createElement(App));
    await t.waitFor(
      () =>
        q(".design-canvas") &&
        !q('[aria-label="项目管理"]').disabled &&
        stored().documentsByPath &&
        all(".photo-row").length === count,
      "Studio not ready",
      15000,
    );
    await document.fonts.ready;
    await t.frame();
  }
  async function restart() {
    root.unmount();
    root = createRoot(host);
    await mount();
  }
  try {
    await mount();
    return {
      host,
      q,
      all,
      button,
      stored,
      cleanup,
      press,
      click,
      paths,
      previews,
      exports,
      records,
      restart,
      preflights,
    };
  } catch (e) {
    cleanup();
    throw e;
  }
}
