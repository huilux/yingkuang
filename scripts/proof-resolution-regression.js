(async () => {
  const t = await import("/scripts/konva-test-utils.js");
  const url = (n) =>
    performance.getEntriesByType("resource").find((e) => e.name.includes("/deps/" + n + ".js?")).name;
  const { default: React } = await import(url("react")),
    {
      default: { createRoot },
    } = await import(url("react-dom_client"));
  const { ExportLayoutPreview } = await import("/src/ExportLayoutPreview.tsx");
  const { makeDeliveryProof } = await import("/src/delivery-proof.ts");
  const { documentPreviewImage } = await import("/src/TemplatePreview.tsx");
  const { builtInTemplates } = await import("/src/editor-model.ts");
  const { exportDocument } = await import("/src/export-workflow.ts");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const p = {
    width: 1920,
    height: 1280,
    id: "p",
    fileName: "demo.jpg",
    path: "demo.jpg",
    thumbnailDataUrl: "/demo.jpg",
    metadata: { make: "SONY", model: "ILCE-7M4", focalLength: "60mm", iso: "ISO125" },
  };
  const original = builtInTemplates().find((t) => t.id === "wm-001").layouts.landscape;
  const show = (w) => {
    const settings = { size: "exact", width: w, height: w / 3, format: "jpeg", quality: 80 };
    const item = { document: exportDocument(original, settings), path: p.path, overrides: {} };
    const proof = makeDeliveryProof({ request: { items: [item], settings } }, [p]);
    root.render(React.createElement(ExportLayoutPreview, { proof, valid: true, onNavigate: () => {} }));
    return proof;
  };
  try {
    show(1920);
    const src = () => host.querySelector("img")?.src;
    await t.waitFor(() => src(), "Missing large preview");
    const large = src(),
      proof = show(240);
    const small = await documentPreviewImage(
      proof.item.document,
      proof.photo,
      new AbortController().signal,
      980,
      false,
      240,
    );
    t.assert(large !== small, "The fixture must require a thicker divider at small sizes");
    await t.waitFor(() => src() === small, "Same-ratio resize reused the wrong line width", 2500);
    show(1920);
    await t.waitFor(() => src() === large, "Returning to the original size changed the proof");
    return { resolutionCache: true };
  } finally {
    root.unmount();
    host.remove();
  }
})();
