// Real WebKit SVG decoding and layout, with generated marks only.
(async () => {
  const { assert } = await import("/scripts/konva-test-utils.js");
  const { importSignatureImage, loadMarkPreview } = await import("/src/signature-image.ts");
  const { signatureDimensions, parsePersonalProfile, profileFields, emptyPersonalProfile } = await import(
    "/src/personal-profile.ts"
  );
  const { resolveLayerText, nextLayer, calculateGeometry } = await import("/src/editor-model.ts");
  const { resolveBrowserLayout, measureBrowserLayers } = await import("/src/browser-layout.ts");
  const { freezeExportText } = await import("/src/browser-export-text.ts");
  const { buildExportPlan } = await import("/src/export-workflow.ts");
  const { ensureFontsLoaded } = await import("/src/font-library.ts");
  const { readTemplateLibrary } = await import("/src/template-library.ts");
  const { documentPreviewImage } = await import("/src/TemplatePreview.tsx");
  const file = (body) =>
    new File(
      ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 20">' + body + "</svg>"],
      "Sample.svg",
      { type: "image/svg+xml" },
    );
  for (const bad of [
    "<script/>",
    "<text>Hello</text>",
    '<image href="file:///test"/>',
    '<path onload="event"/>',
    "<foreignObject/>",
    '<rect style="fill:url(https://example.com/x)"/>',
    '<use href="#x"/>',
  ]) {
    let rejected = false;
    try {
      await importSignatureImage(file('<rect width="10" height="10"/>' + bad));
    } catch {
      rejected = true;
    }
    assert(rejected, "Accepted unsupported SVG " + bad);
  }
  const dataUrl = await importSignatureImage(
    file(
      '<defs><linearGradient id="a"><stop stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient></defs><path fill="url(#a)" d="M0 0H80V20H0Z"/>',
    ),
  );
  const fresh = await import("/src/static-svg.ts?restart");
  assert(fresh.svgDimensions(dataUrl)?.height === 20, "Cannot reopen saved SVG after a restart");
  const shot = await loadMarkPreview(dataUrl, "#ffaa00", true);
  const cx = shot.getContext("2d");
  assert(
    cx.getImageData(0, 0, 1, 1).data[3] === 0 && cx.getImageData(512, 512, 1, 1).data[1] === 170,
    "circle or tint failed",
  );
  const asset = { id: "sample", dataUrl, name: "Sample" };
  const raw = JSON.stringify({
    ...emptyPersonalProfile(),
    name: "A. Chen",
    signatures: [asset],
    activeSignatureId: asset.id,
    marks: [{ ...asset, match: "NIKON", variant: "standard" }],
  });
  const profile = profileFields(parsePersonalProfile(raw));
  assert(signatureDimensions(profile.signatureDataUrl).width === 80, "SVG intrinsic size lost");
  const t = await import("/scripts/konva-test-utils.js");
  const resource = (name) =>
    performance.getEntriesByType("resource").find((e) => e.name.includes("/deps/" + name + ".js?")).name;
  const { default: React } = await import(resource("react"));
  const {
    default: { createRoot },
  } = await import(resource("react-dom_client"));
  const { PersonalProfileDialog } = await import("/src/PersonalProfileDialog.tsx");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let saved;
  try {
    const button = (name) => [...host.querySelectorAll("button")].find((b) => b.textContent.trim() === name);
    root.render(
      React.createElement(PersonalProfileDialog, {
        profile: emptyPersonalProfile(),
        error: "",
        onSave: (value) => {
          saved = value;
        },
        onClose: () => {},
        onReset: () => {},
      }),
    );
    await t.waitFor(() => button("自定义标识"), "No library tab");
    button("自定义标识").click();
    await t.frame();
    const transfer = new DataTransfer();
    transfer.items.add(file('<rect width="80" height="20"/>'));
    const png = document.createElement("canvas");
    png.width = 64;
    png.height = 64;
    png.getContext("2d").fillRect(0, 0, 64, 64);
    transfer.items.add(
      new File([await new Promise((r) => png.toBlob(r))], "Nikon-color.png", { type: "image/png" }),
    );
    const input = host.querySelector('[aria-label="选择标识文件"]');
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await t
      .waitFor(() => host.querySelectorAll(".brand-row img").length === 2, "Mixed batch did not import")
      .catch((err) => {
        throw Error(err + " " + host.innerText + " " + transfer.files.length);
      });
    t.change(host.querySelector(".brand-row input"), "NIKON CORPORATION");
    await t.frame();
    button("个人署名").click();
    await t.frame();
    const upload = host.querySelector('input[type="file"]');
    const one = new DataTransfer();
    one.items.add(file('<rect width="80" height="20"/>'));
    upload.files = one.files;
    upload.dispatchEvent(new Event("change", { bubbles: true }));
    await t.waitFor(() => host.querySelector(".signature-card img"), "No SVG signature");
    assert(!saved, "Imported assets saved without confirmation");
    button("保存个人署名").click();
    await t.frame();
    const stored = parsePersonalProfile(JSON.stringify(saved));
    assert(
      stored.marks.length === 2 &&
        stored.marks[0].match === "NIKON CORPORATION" &&
        stored.marks[1].variant === "color" &&
        stored.signatures.length === 1,
      "Edited rules or signature lost",
    );
  } finally {
    root.unmount();
    host.remove();
  }
  const photo = {
    width: 1500,
    height: 1000,
    profile,
    id: "brand",
    path: "example.jpg",
    fileName: "example.jpg",
    thumbnailDataUrl: "/demo.jpg",
    metadata: {
      make: "NIKON CORPORATION",
      model: "Z 8",
      camera: "Nikon Z 8",
      lens: "NIKKOR Z 35mm",
      focalLength: "35mm",
      iso: "ISO100",
      aperture: "f/2",
      shutter: "1/250s",
      capturedAt: "2026:06:11 12:00:00",
    },
  };
  const templates = readTemplateLibrary().templates.filter(
    (t) =>
      t.builtIn &&
      (t.id.startsWith("wm-") ||
        t.id.startsWith("no-exif-") ||
        ["curated-editorial-monograph", "curated-dark-studio-spec"].includes(t.id)),
  );
  assert(templates.length >= 15, "Missing built-in photography watermarks on startup");
  const layer = nextLayer("brandMark", 0);
  assert(
    resolveLayerText(layer, photo) === dataUrl &&
      resolveLayerText(nextLayer("make", 1), photo) === photo.metadata.make,
    "brand text replaced by image",
  );
  const doc = templates.find((t) => t.id === "wm-001").layouts.landscape;
  const settings = {
    size: "original",
    directory: "/tmp",
    range: "all",
    format: "png",
    quality: 90,
    suffix: "-art",
  };
  const plan = buildExportPlan({
    photos: [photo],
    documents: { brand: doc },
    settings,
    checkedIds: [],
    activeId: photo.id,
  });
  assert(
    plan.items[0].overrides["brandMark:brand"] === dataUrl &&
      !JSON.stringify(plan.items[0].document).includes("data:image"),
    "artwork snapshot leaked",
  );
  await ensureFontsLoaded(templates.flatMap((t) => t.layouts.landscape.layers.map((l) => l.fontFamily)));
  let checked = 0;
  const collisions = [];
  for (const template of templates) {
    for (const ratio of [1.5, 0.667, 1, 1.778, 0.5625, 1.1, 1.333]) {
      for (const variant of [
        "local",
        "long",
        "empty",
        "mixed",
        "lens",
        "partial",
        "screen",
        "mobile",
        "multilingual",
        "narrow",
        "caption",
      ]) {
        const sample = {
          ...photo,
          width: Math.round(1000 * ratio),
          profile:
            variant === "local"
              ? profile
              : variant === "mixed"
                ? {
                    ...profile,
                    name: "LONG PHOTOGRAPHY NAME",
                    marks: [
                      { ...profile.marks[0], match: "HASSELBLAD" },
                      { ...profile.marks[0], match: "头像" },
                      { ...profile.marks[0], match: "工作室" },
                    ],
                  }
                : undefined,
          metadata:
            variant === "local"
              ? photo.metadata
              : variant === "empty"
                ? {}
                : {
                    ...photo.metadata,
                    make: "HASSELBLAD",
                    camera: "HASSELBLAD X2D 100C Earth Explorer",
                    model: "X2D 100C Earth Explorer Edition",
                    lens: "XCD 2,5/55V + Extension Tube 16mm",
                    focalLength: "1200mm",
                    aperture: "f/16",
                    shutter: "1/8000s",
                    iso: "ISO12800",
                  },
        };
        if (variant === "lens")
          sample.metadata = {
            make: "NIKON CORPORATION",
            lens: "NIKKOR Z 70-200mm f/2.8 VR S",
            capturedAt: "2026:05:14 15:21:12",
          };
        if (variant === "partial") {
          sample.profile = profile;
          sample.metadata = {
            make: "NIKON CORPORATION",
            "exif:LensMake": "ZEISS",
            iso: "ISO100",
            capturedAt: "2026:05:14 15:21:12",
          };
        }
        if (variant === "screen")
          sample.metadata = {
            ...photo.metadata,
            focalLength: "60mm",
            aperture: "f/5.6",
            shutter: "1/60s",
            iso: "ISO125",
            exposureBias: "-1.33EV",
          };
        if (variant === "mobile")
          sample.metadata = {
            ...photo.metadata,
            make: "HUAWEI",
            model: "HUAWEI Pura90 Pro Max",
            "exif:LensMake": "XMAGE",
            exposureBias: "0",
          };
        if (variant === "multilingual" || variant === "narrow") {
          sample.metadata = {
            ...photo.metadata,
            camera: "Sony α7S II",
            make: "SONY",
            model: "ILCE-7SM2",
            lens: "FE 70–200mm F2.8 GM OSS II",
            exposureBias: "-1.33 EV",
            focalLength: "1200mm",
            aperture: "f/11",
            shutter: "1/8000s",
            iso: "ISO12800",
          };
          sample.profile = { ...profile, name: "摄影师 · 陈明 2026" };
        }
        const authored = structuredClone(template.layouts[ratio >= 1 ? "landscape" : "portrait"]);
        if (variant === "narrow") {
          for (const layer of authored.layers) if (layer.source.startsWith("exif:GPS")) layer.visible = true;
          sample.metadata["exif:GPSLatitude"] = "52°13′14″N";
          sample.metadata["exif:GPSLongitude"] = "124°04′53″N";
        }
        if (variant === "caption") {
          sample.metadata = {
            ...photo.metadata,
            camera: "川西 · 贡嘎日照金山 2026",
            model: "α7S III",
            lens: "FE 70–200mm F2.8 GM OSS II 增距镜 1.4×",
            shutter: "1/60s",
            iso: "ISO125",
            exposureBias: "-1.33 EV",
          };
          sample.profile = { ...profile, name: "摄影师 · 林祎" };
        }
        const layout = resolveBrowserLayout(authored, sample);
        const frozen = freezeExportText(layout, sample, true);
        const exp = frozen.layers.filter((l) => l.groupId === "exposure" && l.customValue);
        assert(
          !exp.length || exp.every((l) => l.fontSize === exp[0].fontSize),
          template.id + " uneven exposure group",
        );
        assert(!JSON.stringify(frozen).includes("data:image/"), "Artwork serialized as text");
        const rect = calculateGeometry(sample, layout);
        const bounds = measureBrowserLayers(
          layout,
          sample,
          layout.layers.map((l) => l.id),
        );
        for (const [i, { id, bounds: b }] of bounds.entries()) {
          const key = template.id + "/" + ratio + "/" + variant + "/" + id;
          assert(
            b.x >= -1 && b.y >= -1 && b.x + b.width < rect.width + 1 && b.y + b.height < rect.height + 1,
            "Off canvas " + key,
          );
          for (const other of bounds.slice(0, i)) {
            const a = other.bounds;
            if (id === "bar" || other.id === "bar") continue;
            if (
              Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1 &&
              Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 1
            )
              collisions.push(key + "+" + other.id);
          }
        }
        checked++;
      }
    }
    const preview = await documentPreviewImage(
      template.layouts.landscape,
      photo,
      new AbortController().signal,
      360,
    );
    assert(preview?.startsWith("data:image/"), template.id + " preview missing");
  }
  assert(!collisions.length, JSON.stringify(collisions.slice(0, 20)));
  return { checked, templates: templates.length, svg: true };
})();
