// Invoked by render-parity.py. The real WebKit preview supplies the expected
// ink bounds and freezes the same export documents that go to the desktop app.
(async () => {
  const { builtInTemplates, templateLayoutFor, layerPosition, calculateGeometry, resolveLayerText } =
    await import("/src/editor-model.ts");
  const { ensureFontsLoaded, builtinFonts } = await import("/src/font-library.ts");
  const { resolveBrowserLayout } = await import("/src/browser-layout.ts");
  const { editableLayout } = await import("/src/document-layout.ts");
  const { buildExportPlan, minimumDotDiameter } = await import("/src/export-workflow.ts");
  const { prepareExportDocument } = await import("/src/browser-export-text.ts");
  const { isGraphicSource, paintGraphicLayer } = await import("/src/layer-graphics.ts");
  const { isVisible } = await import("/src/canvas-camera.ts");
  const { checkPhoto } = await import("/src/workspace/photo-checks.ts");
  const { layoutWatermarkText, paintWatermarkText } = await import("/src/watermark-text.ts");
  const templates = builtInTemplates();
  await ensureFontsLoaded(builtinFonts.map((f) => f.value));
  await document.fonts.ready;
  const normal = {
    camera: "Sony α7S II",
    make: "SONY",
    model: "ILCE-7SM2",
    iso: "ISO125",
    focalLength: "60mm",
    aperture: "f/5.6",
    shutter: "1/60s",
    capturedAt: "2026:12:17 16:38:52",
    exposureBias: "-1.33EV",
    lens: "FE 70–200mm F2.8 GM OSS II",
  };
  const profiles = {
    normal,
    om: {
      ...normal,
      make: "OM Digital Solutions",
      model: "OM-1MarkII",
      camera: "OM SYSTEM OM-1 Mark II",
      lens: "M.Zuiko Digital ED 150-400mm F4.5 TC1.25x IS PRO",
      focalLength: "500mm",
      aperture: "f/5.6",
      shutter: "1/32000s",
      iso: "ISO102400",
    },
    canon: {
      ...normal,
      make: "Canon",
      model: "Canon EOS R5 Mark II",
      camera: "Canon EOS R5 Mark II",
      lens: "RF100-500mm F4.5-7.1 L IS USM + EXTENDER RF1.4x",
      focalLength: "700mm",
      aperture: "f/10",
      shutter: "1/6400s",
      iso: "ISO25600",
    },
    fuji: {
      ...normal,
      make: "FUJIFILM",
      model: "GFX100S II",
      camera: "FUJIFILM GFX100S II",
      lens: "GF100-200mmF5.6 R LM OIS WR + 1.4x",
      focalLength: "280mm",
      aperture: "f/8",
      shutter: "1/10000s",
      iso: "ISO12800",
    },
    apple: {
      ...normal,
      make: "Apple",
      model: "iPhone 15 Pro Max",
      camera: "Apple iPhone 15 Pro Max",
      lens: "iPhone 15 Pro Max back triple camera 15.66mm f/2.8",
      focalLength: "15.7mm",
      aperture: "f/2.8",
      shutter: "1/15949s",
      iso: "ISO100",
    },
    samsung: {
      ...normal,
      make: "samsung",
      model: "SM-S928B",
      camera: "samsung SM-S928B",
      lens: "Samsung Galaxy S24 Ultra Rear Camera",
      focalLength: "23.0mm",
      aperture: "f/3.4",
      shutter: "1/5000s",
      iso: "ISO3200",
    },
    standard: {
      make: "FUJIFILM",
      model: "X-T5",
      camera: "FUJIFILM X-T5",
      lens: "XF35mmF1.4 R",
      focalLength: "35mm",
      aperture: "f/1.7",
      shutter: "1/500s",
      iso: "ISO100",
      capturedAt: "2026:08:22 18:42:10",
    },
    audit: {
      make: "HASSELBLAD",
      model: "X2D 100C Earth Explorer Edition",
      camera: "HASSELBLAD X2D 100C Earth Explorer",
      lens: "XCD 2,5/55V + Extension Tube 16mm",
      focalLength: "55mm",
      focalLength35mm: "43mm",
      aperture: "f/2.5",
      shutter: "1/1250s",
      iso: "ISO6400",
      capturedAt: "2026:12:14 21:35:09",
    },
    tele: {
      make: "NIKON CORPORATION",
      model: "NIKON Z 9",
      camera: "NIKON Z 9",
      lens: "NIKKOR Z 180-600mm f/5.6-6.3 VR",
      focalLength: "600mm",
      aperture: "f/6.3",
      shutter: "1/8000s",
      iso: "ISO12800",
      capturedAt: "2026:12:17 16:38:52",
      exposureBias: "+1.67EV",
      "exif:LensMake": "NIKON CORPORATION",
    },
    phone: {
      make: "Apple",
      model: "iPhone 16 Pro Max",
      camera: "Apple iPhone 16 Pro Max",
      lens: "iPhone 16 Pro Max back triple camera 6.765mm f/1.78",
      focalLength: "6.8mm",
      aperture: "f/1.8",
      shutter: "1/10526s",
      iso: "ISO100",
      capturedAt: "2026:12:17 16:38:52",
      exposureBias: "0 EV",
    },
    missing: {},
    partial: {
      camera: "Canon EOS R5",
      model: "EOS R5",
      shutter: "1/1000s",
      iso: "ISO1600",
      capturedAt: "2026:10:17 13:10:00",
    },
  };

  const usual = [
    [1920, 1280],
    [850, 1280],
    [1280, 1280],
    [1920, 1080],
    [720, 1280],
    [1024, 1280],
  ];
  const longGear = [
    [1280, 1280],
    [1344, 1280],
    [1600, 1200],
    [960, 1280],
    [1240, 1280],
    [1920, 1280],
  ];
  const canvas = document.createElement("canvas");
  document.querySelector(".design-canvas .konvajs-content").appendChild(canvas);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const results = [];
  const signals = new AbortController();
  const cache = new WeakMap();
  async function inspect(key, source, photo, output, scaled = false, quality) {
    const display = resolveBrowserLayout(source, photo);
    const authored = editableLayout(source, display);
    const settings = {
      range: "current",
      format: quality ? "jpeg" : "png",
      quality: quality ?? 92,
      directory: ".",
      suffix: "",
      size: output ? "exact" : "original",
      width: output?.[0],
      height: output?.[1],
    };
    const plan = buildExportPlan({
      photos: [photo],
      documents: { [photo.id]: authored },
      settings,
      activeId: photo.id,
      checkedIds: [photo.id],
    });
    if (plan.issues.length) throw Error(key + " / " + plan.issues[0].message);
    const item = plan.items[0];
    const frozenPhoto = { ...photo, crop: item.crop, overrides: item.overrides };
    // Standard output is compared to the editor; exact output is compared to
    // its delivery proof. The native input always goes through the real queue path.
    const doc = output
      ? resolveBrowserLayout(item.document, frozenPhoto, {
          width: output[0],
          dotDiameter: minimumDotDiameter(settings),
        })
      : display;
    const issues = await checkPhoto(cache, photo, doc, signals.signal);
    const issue = issues.find((i) => i.blocking);
    if (issue) throw Error(key + " / " + issue.layerId + " " + issue.message);
    const geometry = calculateGeometry(photo, doc);
    const boxes = {},
      pixels = new Map();
    for (const layer of doc.layers) {
      if (!isVisible(layer, doc.regions)) continue;
      // A full-bleed background plate is meant to sit behind its labels.
      if (layer.shapeOptions?.fullWidth && layer.shapeOptions.kind === "rect") continue;
      const label = resolveLayerText(layer, photo),
        graphic = isGraphicSource(layer.source);
      if (!graphic && !label.trim()) continue;
      const layout = layoutWatermarkText(layer, label);
      const pos = layerPosition(layer, geometry);
      const w = layer.rotation ? layout.height : layout.width,
        h = layer.rotation ? layout.width : layout.height;
      const guard = Math.max(16, Math.ceil(layer.fontSize / 2));
      const x = Math.floor(pos.x - w / 2) - guard,
        y = Math.floor(pos.y - h / 2) - guard;
      canvas.width = Math.ceil(w) + guard * 2 + 2;
      canvas.height = Math.ceil(h) + guard * 2 + 2;
      ctx.translate(pos.x - x, pos.y - y);
      ctx.rotate((layer.rotation * Math.PI) / 180);
      ctx.translate(-layout.width / 2, -layout.height / 2);
      ctx.globalAlpha = layer.opacity;
      if (graphic) paintGraphicLayer(ctx, layer, []);
      else paintWatermarkText(ctx, layout, layer.color);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let left = Infinity,
        top = Infinity,
        right = -Infinity,
        bottom = -Infinity;
      for (let i = 3; i < data.length; i += 4)
        if (data[i] >= Math.max(1, 42 * layer.opacity)) {
          const j = (i - 3) / 4,
            col = x + (j % canvas.width),
            row = y + Math.floor(j / canvas.width);
          left = Math.min(left, col);
          top = Math.min(top, row);
          right = Math.max(right, col);
          bottom = Math.max(bottom, row);
          const coord = row * 65536 + col;
          if (pixels.has(coord))
            throw Error(key + " preview intersection: " + pixels.get(coord) + " / " + layer.id);
          pixels.set(coord, layer.id);
        }
      if (!Number.isFinite(left)) throw Error(key + " missing preview: " + layer.id);
      const fullRule = layer.shapeOptions?.kind === "line" && layer.shapeOptions.fullWidth;
      if (
        top < -1 ||
        bottom > geometry.height + 1 ||
        (!fullRule && (left < -1 || right > geometry.width + 1))
      ) {
        throw Error(key + " clipped preview: " + layer.id);
      }
      boxes[layer.id] = [left, top, right, bottom];
    }
    const frozen = prepareExportDocument(item.document, frozenPhoto, settings);
    // Filter independently. A guard using preview IDs here would silently
    // delete an extra separator (or a reappearing blank field) in the export.
    const exported = frozen.layers.filter(
      (layer) =>
        isVisible(layer, frozen.regions) &&
        !(layer.shapeOptions?.fullWidth && layer.shapeOptions.kind === "rect") &&
        (isGraphicSource(layer.source) || resolveLayerText(layer, frozenPhoto).trim()),
    );
    const expected = Object.keys(boxes).sort(),
      actual = exported.map((layer) => layer.id).sort();
    if (JSON.stringify(expected) !== JSON.stringify(actual))
      throw Error(key + " preview layers " + expected + " / export layers " + actual);
    const encoded =
      exported.some((layer) => layer.shapeOptions?.kind === "dot") &&
      (key.endsWith("/normal/1920/810/480x203") ||
        (quality === 1 && key.startsWith("curated-minimal-museum-mat/")) ||
        (quality !== undefined && key.startsWith("curated-editorial-zine-cover/")));
    if (!encoded) frozen.layers = exported;
    results.push({
      key,
      width: photo.width,
      height: photo.height,
      request: { ...item, document: frozen },
      boxes,
      scaled,
      encoded,
      raster: quality ? { width: output[0], height: output[1], quality } : undefined,
    });
  }
  try {
    for (const [profile, metadata] of Object.entries(profiles)) {
      const sizes = ["om", "canon", "fuji", "apple", "samsung"].includes(profile) ? longGear : usual;
      for (const [width, height] of sizes) {
        const photo = {
          id: "demo",
          width,
          height,
          path: "demo.jpg",
          fileName: "demo.jpg",
          metadata,
          profile: {
            name:
              profile === "missing" ? "" : profile === "tele" ? "摄影师 林明 · Studio Chen" : "Studio Author",
            copyright: "",
          },
        };
        for (let templateIndex = 0; templateIndex < templates.length; templateIndex++) {
          const template = templates[templateIndex];
          await inspect(
            [template.id, profile, width, height].join("/"),
            templateLayoutFor(template, photo),
            photo,
          );
          if ((templateIndex + 1) % 8 === 0 || templateIndex === templates.length - 1) {
            window.webkit.messageHandlers.regression.postMessage(
              JSON.stringify({ progress: "Template comparisons: " + results.length }),
            );
          }
        }
      }
    }
    const official = results.length;
    const extended = {
      normal,
      audit: profiles.audit,
      longBody: {
        ...profiles.om,
        camera: "OM DIGITAL SOLUTIONS OM SYSTEM OM-1 Mark II",
        model: "OM DIGITAL SOLUTIONS OM SYSTEM OM-1 Mark II",
        lens: "M.Zuiko Digital ED 150-400mm F4.5 TC1.25x IS PRO + MC-20 2x Teleconverter",
      },
      canon: profiles.canon,
      iso: { make: "SONY", iso: "ISO12800", capturedAt: normal.capturedAt },
      focal: { focalLength: "600mm" },
      phone: profiles.phone,
      tele: { ...profiles.tele, iso: "ISO102400", shutter: "1/32000s" },
      long: {
        ...normal,
        camera: "Panasonic LUMIX DC-S5M2X",
        make: "Panasonic",
        model: "DC-S5M2X",
        lens: "LUMIX S 70-300/F4.5-5.6 MACRO O.I.S.",
        focalLength: "300mm",
        shutter: "1/3200s",
        iso: "ISO12800",
      },
      cn: { ...normal, camera: "美丽深圳 · April深圳", model: "旅行日记", lens: "人像镜头 85mm F1.4" },
    };
    // Source orientation and final canvas ratio are independent.
    const shapes = [
      [1280, 1280],
      [1920, 1280],
      [850, 1280],
      [1920, 810],
      [1279, 1280],
      [1200, 1280],
      [1140, 1280],
      [1920, 810, [480, 203]],
      [1280, 1280, [1920, 1080]],
      [1280, 1280, [2400, 1000]],
      [1920, 1280, [2400, 1000]],
      [850, 1280, [1920, 1080]],
      [1920, 1280, [1540, 1540]],
      [850, 1280, [1540, 1540]],
      [1920, 1280, [1200, 1500]],
      [1280, 1280, [1080, 1920]],
    ];
    for (const [name, metadata] of Object.entries(extended)) {
      for (const [width, height, output] of shapes) {
        const photo = {
          id: "extra",
          width,
          height,
          path: "demo.jpg",
          fileName: "demo.jpg",
          metadata,
          profile: { name: "Studio Chen" },
        };
        for (let templateIndex = 0; templateIndex < templates.length; templateIndex++) {
          const template = templates[templateIndex];
          const scaled =
            (!output && ["normal", "audit", "tele", "phone", "iso"].includes(name)) ||
            (name === "iso" && output?.[0] === 2400) ||
            (name === "normal" && output?.[0] === 480) ||
            (["curated-blur-dual-pill", "curated-lab-night", "curated-dark-cinema-letterbox"].includes(
              template.id,
            ) &&
              !!output);
          await inspect(
            [template.id, name, width, height, output?.join("x") ?? "original"].join("/"),
            templateLayoutFor(template, photo),
            photo,
            output,
            scaled,
          );
          if ((templateIndex + 1) % 8 === 0 || templateIndex === templates.length - 1) {
            window.webkit.messageHandlers.regression.postMessage(
              JSON.stringify({ progress: "Output comparisons: " + results.length }),
            );
          }
        }
      }
    }
    const outputCases = results.length - official;
    // Match the exact output raster. Downsampling an already frozen layout
    // bypasses the dot clearance and minimum printed type size.
    for (const [sourceHeight, width, height, quality] of [
      [1280, 480, 160, 80],
      [810, 320, 135, 80],
      [480, 480, 120, 92],
      [810, 480, 203, 1],
    ]) {
      const photo = {
        id: "dot",
        width: 1920,
        height: sourceHeight,
        path: "demo.jpg",
        fileName: "demo.jpg",
        metadata: normal,
        profile: { name: "Studio Chen" },
      };
      for (const template of templates) {
        const doc = templateLayoutFor(template, photo);
        if (!doc.layers.some((l) => l.shapeOptions?.kind === "dot")) continue;
        await inspect(
          [template.id, "small", sourceHeight, width, height, quality].join("/"),
          doc,
          photo,
          [width, height],
          false,
          quality,
        );
      }
    }
    const small = results.length - official - outputCases;
    // Stress explicit tracking at the editor's maximum size. Ligatures and
    // adjoining CJK glyphs exposed baseline drift that normal captions hide.
    const photo = {
      id: "tracked",
      path: "demo.jpg",
      fileName: "demo.jpg",
      width: 1500,
      height: 1000,
      metadata: normal,
    };
    const note = templates.find((t) => t.id === "curated-film-polaroid");
    for (const family of [
      "Caveat",
      "Cormorant Garamond",
      "Outfit",
      "Inter",
      "Antonio",
      "Allura",
      "Sacramento",
      "Roboto Condensed",
      "Instrument Serif",
      "Cinzel",
    ]) {
      for (const sample of [
        "Qu",
        "MQ",
        "fl",
        "fi",
        "ff",
        "ffi",
        "fj",
        "Áf",
        "A Very fine day",
        "Coffee",
        "Tokyo",
        "Quebec",
        "office",
        "April深圳",
        "Hello",
        "Happy",
        "SOS",
        "YESTERDAY",
        "WATERFALL",
        "Photography",
      ]) {
        const doc = structuredClone(templateLayoutFor(note, photo));
        const layer = doc.layers.find((l) => l.source === "custom");
        doc.layers = [layer];
        Object.assign(layer, {
          region: "canvas",
          fontFamily: builtinFonts.find((f) => f.family === family).value,
          fontSize: 120,
          fontWeight: 400,
          letterSpacing: 0.03,
          customValue: sample,
          x: 0.5,
          y: 0.5,
          textOptions: { maxWidth: 140 },
        });
        await inspect(family + " / " + sample, doc, photo);
      }
    }
    const tracked = results.length - official - outputCases - small;
    for (const fontWeight of [400, 500, 600, 700]) {
      for (const family of ["Outfit", "Inter", "Noto Sans SC", "Noto Serif SC"]) {
        for (const customValue of ["2026-12-18 1/250s", "FUJIFILM X-T5 | 35mm  ƒ/1.4", "A\tB"]) {
          const doc = structuredClone(templateLayoutFor(note, photo));
          const layer = doc.layers.find((l) => l.source === "custom");
          delete doc.distributions;
          delete doc.alignments;
          doc.layers = [layer];
          Object.assign(layer, {
            region: "canvas",
            fontFamily: builtinFonts.find((f) => f.family === family).value,
            fontSize: 58,
            fontWeight,
            letterSpacing: 0,
            customValue,
            x: 0.5,
            y: 0.5,
            textOptions: { maxWidth: 140 },
          });
          await inspect([family, fontWeight, customValue].join(" / "), doc, photo);
        }
      }
    }
    // Large sizes expose kerning between words and mark attachment that
    // can be hidden by a small font or an overly tight sampling bitmap.
    const weighted = results.length - official - outputCases - small - tracked;
    for (const [family, customValue] of [
      ["Inter", "T. ".repeat(10) + "T"],
      ["Inter", "AV. ".repeat(6) + "AV"],
      ["Outfit", "THE ART OF TRAVEL"],
      ["Outfit", "AV. ".repeat(6) + "AV"],
      ["Instrument Serif", "i . ‧ . · . ‧ . · ."],
      ["Noto Sans SC", "a\u0301b\u0301c\u0301 ã æ"],
      ["Noto Serif SC", "a\u0301b\u0301c\u0301 ã æ"],
      ["Antonio", "a\u0301b\u0301c\u0301 ã æ"],
    ]) {
      for (const fontWeight of [500, 600, 700]) {
        const doc = structuredClone(templateLayoutFor(note, photo));
        const layer = doc.layers.find((l) => l.source === "custom");
        delete doc.alignments;
        delete doc.distributions;
        doc.layers = [layer];
        Object.assign(layer, {
          region: "canvas",
          fontFamily: builtinFonts.find((f) => f.family === family).value,
          fontSize: 120,
          fontWeight,
          letterSpacing: 0,
          lineHeight: 0.85,
          customValue,
          x: 0.5,
          y: 0.5,
          textOptions: { maxWidth: 142 },
        });
        await inspect([family, fontWeight, customValue].join(" / "), doc, photo);
      }
    }
    const { buildContactSheetJobs, defaultContactSheet } = await import("/src/contact-sheet.ts");
    const { prepareCellDocument } = await import("/src/browser-export-text.ts");
    const sheets = [];
    for (const [id, portrait, width, height, margin, zoom] of [
      ["curated-blur-cinema-palette", true, 165, 188, 15, 0.92],
      ["curated-blur-floating-glass", true, 165, 188, 15, 0.92],
      ["curated-social-4x5-white", false, 360, 227, 9, 0.37],
    ]) {
      const p = {
        ...photo,
        width: 1920,
        height: 1280,
        crop: portrait ? { x: 0, y: 0, width: 1, height: 1, rotation: 90 } : undefined,
        metadata: {
          make: "SONY",
          model: "ILCE-7M4",
          camera: "ILCE-7M4",
          iso: "ISO125",
          focalLength: "60mm",
          aperture: "f/5.6",
          shutter: "1/60s",
          capturedAt: "2026:12:17 16:38:52",
          lens: "FE 50mm F1.4 GM",
          exposureBias: "-1.33EV",
        },
      };
      const document = templateLayoutFor(
        templates.find((t) => t.id === id),
        p,
      );
      const settings = {
        range: "all",
        format: "jpeg",
        quality: 1,
        size: "original",
        suffix: "-sheet",
        directory: ".",
      };
      const plan = buildExportPlan({
        photos: [p],
        activeId: p.id,
        checkedIds: [],
        documents: { [p.id]: document },
        settings,
      });
      const grid = {
        ...defaultContactSheet(),
        columns: 1,
        rows: 1,
        width: width + 2 * margin,
        height: height + 2 * margin,
        gap: 0,
        margin,
        caption: true,
        useTemplate: true,
        fit: "contain",
      };
      const [job] = buildContactSheetJobs(plan.items, settings, grid, {
        placements: [{ x: 0.5, y: 0.5, fit: "contain", zoom }],
        marks: [],
        prepareCell: (item, _, cell, caption) =>
          prepareCellDocument(item.document, { ...p, overrides: item.overrides }, cell, caption, settings),
      });
      sheets.push([id, job.request.items[0]]);
    }
    return {
      sheets,
      templates: templates.length,
      official,
      outputCases,
      small,
      tracked,
      weighted,
      large: results.length - official - outputCases - small - tracked - weighted,
      results,
    };
  } finally {
    canvas.remove();
  }
})();
