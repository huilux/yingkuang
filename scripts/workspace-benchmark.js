// Run with bash scripts/ci/webkit.sh workspace-benchmark.js. No IPC or photograph files.
(async () => {
  const { default: catalog } = await import("/src/data/builtin-templates.json");
  const { documentFromTemplate, serializeTemplateBackup } = await import("/src/template-library.ts");
  const { captureWorkspaceSnapshot, encodeWorkspaceBody } = await import("/src/workspace-snapshot.ts");
  const { createWorkspaceDigest, projectDigest, encodePhotoProject } = await import("/src/project-files.ts");
  const { defaultBatchSyncOptions, synchronizeDocument } = await import("/src/batch-sync.ts");
  const { planBatch, planBatchAsync } = await import("/src/batch-plan.ts");
  const { createLayoutCache } = await import("/src/layout-cache.ts");
  const { resolveBrowserLayout } = await import("/src/browser-layout.ts");
  const { ensureFontsLoaded, fontMetricsRevision } = await import("/src/font-library.ts");
  const { mergeTemplatesWithSources, unpackSourceTemplates } = await import("/src/template-sources.ts");
  const template = catalog.templates.find(item => item.id === catalog.defaultTemplateId);
  const metadata = {
    make: "LUMIX", model: "DC-S5M2", camera: "LUMIX DC-S5M2", lens: "50mm F1.8",
    focalLength: "50mm", aperture: "f/2.8", shutter: "1/250s", iso: "ISO100", capturedAt: "2026:08:22 18:42:10",
  };
  function shoot(count) {
    const photos = Array.from({ length: count }, (_, i) => {
      const fileName = "IMG_" + String(i).padStart(5, "0") + ".jpg";
      return { id: "photo-" + i, path: "/demo/2026-12-16/" + fileName, fileName,
        width: 6000, height: 4000, megapixels: 24, thumbnailDataUrl: "", metadata };
    });
    return {
      photos, activeId: photos[0].id, activePath: photos[0].path,
      documents: Object.fromEntries(photos.map(photo => [photo.id, documentFromTemplate(template, photo)])),
      templateByPhoto: Object.fromEntries(photos.map(photo => [photo.id, template.id])),
      saved: { paths: photos.map(photo => photo.path) }, checkedIds: photos.map(photo => photo.id),
      missingPhotos: [], exportSettings: { range: "selected", format: "jpeg", quality: 92 }, referenceEpoch: 0,
    };
  }

  const input = shoot(1000);
  const snapshot = captureWorkspaceSnapshot(input);
  const digest = createWorkspaceDigest();
  const encode = encodeWorkspaceBody(snapshot);
  const report = { photos: input.photos.length, template: template.name, synchronousMedianMs: {} };
  async function measure(name, action) {
    const times = [];
    for (let i = 0; i < 11; i++) {
      await new Promise(resolve => setTimeout(resolve, 12));
      const start = performance.now();
      const result = action(i);
      const elapsed = performance.now() - start;
      await result;
      if (i >= 2) times.push(elapsed);
    }
    report.synchronousMedianMs[name] = times.sort((a, b) => a - b)[4];
  }
  const adjusted = { ...snapshot, checkedPaths: snapshot.checkedPaths.slice(1) };
  if (await digest(adjusted) !== await projectDigest(adjusted)) throw Error("Project digests disagree");
  await measure("fullDigest", i => projectDigest(i % 2 ? adjusted : snapshot));
  await measure("incrementalDigest", i => digest(i % 2 ? adjusted : snapshot));

  // Force strings to materialize in both paths. Neither measurement includes disk I/O.
  const bytes = new TextEncoder();
  await measure("fullNavigation", i => bytes.encode(JSON.stringify(captureWorkspaceSnapshot({
    ...input, activePath: input.photos[i].path, activeId: input.photos[i].id,
  }))));
  await measure("cachedNavigation", i => bytes.encode(encode({ activePath: input.photos[i].path })));

  const options = defaultBatchSyncOptions();
  const document = input.documents[input.activeId];
  await measure("unchangedSettings", () => Object.values(input.documents).map(target =>
    synchronizeDocument(document, target, options)));
  const targets = { photos: input.photos.slice(1), documents: input.documents, templates: input.templateByPhoto };
  await measure("batchPlan", () => planBatch(targets, { kind: "custom", document, options, source: input.photos[0] }));

  // A no-op plan alone misses the cost of projecting actual position
  // changes. Give every photograph a distinct time to exercise both caches.
  const grouped = catalog.templates.find(item => item.id === "wm-003");
  const photos = input.photos.map((photo, i) => {
    const hh = String(Math.floor(i / 60)).padStart(2, "0"), mm = String(i % 60).padStart(2, "0");
    return { ...photo, metadata: { ...metadata, capturedAt: `2026:08:22 ${hh}:${mm}:10` } };
  });
  const source = photos[0], moved = documentFromTemplate(grouped, source);
  await ensureFontsLoaded(moved.layers.map(layer => layer.fontFamily));
  const group = moved.layers.find(layer => layer.source === "iso").groupId;
  if (!group) throw Error("The position benchmark requires a parameter group");
  for (const layer of moved.layers) if (layer.groupId === group) layer.y -= .001;
  let projections = 0;
  const cache = createLayoutCache((doc, photo) => {
    projections++;
    return resolveBrowserLayout(doc, photo);
  }, fontMetricsRevision);
  const rawDocuments = {}, documents = {};
  for (const photo of photos) {
    const doc = documentFromTemplate(grouped, photo);
    rawDocuments[photo.id] = doc;
    documents[photo.id] = cache.prepare(doc, photo).document;
  }
  const start = performance.now();
  let firstSampleMs;
  const plan = await planBatchAsync({
    ...targets, photos: photos.slice(1), rawDocuments, documents, resolve: cache.project, prepare: cache.prepare,
  }, { kind: "custom", source, document: moved, options: { ...options, position: true } }, {
    signal: new AbortController().signal,
    onProgress: (_, samples) => { if (samples.length) firstSampleMs ??= performance.now() - start; },
  });
  const ready = performance.now(), beforeApply = projections;
  for (const item of plan.changes) cache.prepare(item.document, item.photo);
  const reuseMs = performance.now() - ready;
  if (plan.changes.length !== photos.length - 1 || projections !== beforeApply) {
    throw Error("Reviewed positions were lost or measured again on apply");
  }
  report.positionTrial = { targets: plan.changes.length, firstSampleMs, elapsedMs: ready - start, reuseMs };

  const backup = serializeTemplateBackup(catalog.templates, template.id);
  const sources = Array.from({length: 5}, (_, i) => ({config: {id: "demo-" + i, enabled: true}, current: {catalog: backup}}));
  const merge = list => mergeTemplatesWithSources(catalog.templates, list.flatMap(unpackSourceTemplates));
  await measure("fiveNewSources", () => merge(sources.map(source => ({ ...source, current: { ...source.current } }))));
  await measure("fiveUnchangedSources", () => merge(sources));
  const {content} = encodePhotoProject(captureWorkspaceSnapshot(shoot(6000)), "测试项目");
  report.largeProjectBytes = bytes.encode(content).length;
  return report;
})();
