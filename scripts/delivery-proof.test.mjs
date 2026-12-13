import test from "node:test";
import assert from "node:assert/strict";
import { makeDeliveryProof } from "../src/delivery-proof.ts";
import { buildPresetBatch, defaultExportPresets } from "../src/export-presets.ts";
import { createDefaultDocument } from "../src/editor-model.ts";

const photos = ["coast", "palm", "square"].map((name, i) => ({
  id: name,
  path: `/in/${name}.jpg`,
  fileName: name + ".jpg",
  width: [4200, 2700, 1000][i],
  height: [2700, 4200, 1000][i],
  sourceRevision: "version-" + name,
  metadata: {},
}));
const documents = Object.fromEntries(photos.map((p) => [p.id, createDefaultDocument()]));
const presets = defaultExportPresets();
const data = {
  photos,
  documents,
  checkedIds: ["palm", "coast"],
  activeId: "square",
  settings: { ...presets[0].settings, range: "selected", directory: "/out" },
};

test("proof navigation isolates the current file from selection, editing and frozen requests", () => {
  const { jobs } = buildPresetBatch(data, presets, ["social", "archive"], false);
  const before = structuredClone(jobs);
  const initial = makeDeliveryProof(jobs[0], photos);
  assert.equal(initial.total, 2);
  assert.equal(initial.index, 0);
  assert.equal(initial.next, photos[1].path);
  const second = makeDeliveryProof(jobs[0], photos, initial.next);
  assert.equal(second.photo.id, "palm");
  assert.equal(second.next, undefined);
  assert.equal(second.previous, photos[0].path);
  assert.match(second.fileName, /^palm.*社交分享-1\.jpg$/);
  assert.match(second.dimensions, / × 2400$/);
  assert.equal(second.previewJob.request.items.length, 1);
  assert.equal(second.previewJob.request.items[0].sourceRevision, "version-palm");
  const full = makeDeliveryProof(jobs[1], photos, initial.next);
  assert.match(full.fileName, /^palm.*高清留存-2\.jpg$/);
  assert.notEqual(second.dimensions, full.dimensions);
  assert.deepEqual(jobs, before);
  assert.equal(makeDeliveryProof(jobs[0], photos, photos[2].path).index, 0);
  assert.equal(makeDeliveryProof(undefined, photos), undefined);
});

test("proof identifies browser files without native paths and respects exact output dimensions", () => {
  const local = photos.map((photo) => ({ ...photo, path: "" }));
  const { jobs } = buildPresetBatch(
    {
      ...data,
      photos: local,
      settings: { ...data.settings, size: "exact", width: 1080, height: 1350, format: "png" },
    },
    presets,
    [],
    false,
  );
  const proof = makeDeliveryProof(jobs[0], local, "palm");
  assert.equal(proof.dimensions, "1080 × 1350");
  assert.match(proof.fileName, /^palm.*\.png$/);
  assert.equal(proof.previewJob.request.items[0].previewPhotoId, "palm");
});
