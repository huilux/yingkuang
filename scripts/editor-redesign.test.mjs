import test from "node:test";
import assert from "node:assert/strict";
import { EditHistory, retainHistoryPhotos } from "../src/edit-history.ts";
import { createCaptionDraft, createDefaultDocument, nextLayer } from "../src/editor-model.ts";
import { buildPresetBatch, defaultExportPresets } from "../src/export-presets.ts";
import { reviewSets, photosInRange } from "../src/photo-scope.ts";
import { projectDigest } from "../src/project-files.ts";
import { defaultUiPreferences, parseUiPreferences } from "../src/ui-preferences.ts";

test("caption hints cannot enter authored content and a white frame inherits dark text", () => {
  const design = createDefaultDocument();
  design.layers = [{ ...design.layers[0], region: "bottom", visible: true, x: 0.5, color: "#222222" }];
  design.regions.bottom.enabled = true;
  const draft = createCaptionDraft(nextLayer("custom", 3), design);
  assert.equal(draft.customValue, "");
  assert.equal(draft.color, "#222222");
  assert.notEqual(draft.x, 0.5);
  assert.equal(design.layers.length, 1);
  design.layers = [];
  design.frame = { ...design.frame, type: "solid", color: "#ffffff" };
  assert.equal(createCaptionDraft(nextLayer("custom", 0), design).color, "#202122");
});

test("removal prunes both stacks, retains surviving edits and cannot revive a reused ID", () => {
  const history = new EditHistory();
  const entry = (...ids) =>
    Object.fromEntries(
      ["documents", "crops", "overrides", "templates"].map((key) => [
        key,
        Object.fromEntries(ids.map((id) => [id, key + id])),
      ]),
    );
  history.record(entry("removed"));
  history.record(entry("a", "removed"));
  history.record(entry("b", "removed"));
  history.undo(() => entry("b", "removed"));
  history.retain((item) => retainHistoryPhotos(item, new Set(["removed"])));
  assert.deepEqual(
    history.undo(() => entry("a")),
    entry("a"),
  );
  assert.equal(history.canUndo, false);
  assert.deepEqual(
    history.redo(() => entry("a")),
    entry("a"),
  );
  assert.deepEqual(
    history.redo(() => entry("b")),
    entry("b"),
  );
  assert.equal(history.canRedo, false);
});

test("filtered order, checked set and current photo can be disjoint, including an empty result", () => {
  const photos = ["a", "b", "c", "d"].map((id) => ({ id }));
  const sets = reviewSets(photos, new Set(["b", "d", "c"]), [photos[2], photos[1]]);
  assert.deepEqual(
    photosInRange(sets, "filtered").map((item) => item.id),
    ["c", "b"],
  );
  assert.deepEqual(
    photosInRange(sets, "selected").map((item) => item.id),
    ["b", "c", "d"],
  );
  assert.equal(sets.hiddenSelected, 1);
  assert.deepEqual(photosInRange(reviewSets(photos, new Set(), []), "filtered"), []);
});

test("export previews avoid deep clones, use the correct variant and freeze revisions before execution", () => {
  const photo = {
    id: "a",
    fileName: "a.jpg",
    path: "/a.jpg",
    sourceRevision: "v1",
    width: 3840,
    height: 2560,
    metadata: {},
  };
  const doc = createDefaultDocument();
  const presets = defaultExportPresets();
  const args = {
    photos: [photo],
    documents: { a: doc },
    checkedIds: ["a"],
    activeId: "a",
    settings: { ...presets[0].settings, range: "all", directory: "/out" },
  };
  const chosen = ["social", "archive"];
  let copies = 0;
  const clone = globalThis.structuredClone;
  let preview;
  try {
    globalThis.structuredClone = (...values) => {
      copies++;
      return clone(...values);
    };
    preview = buildPresetBatch(args, presets, chosen, false);
  } finally {
    globalThis.structuredClone = clone;
  }
  assert.equal(copies, 0);
  const frozen = buildPresetBatch(args, presets, chosen);
  assert.deepEqual(frozen.plans, preview.plans);
  assert.match(preview.plans[0].sampleDimensions, /2400/);
  assert.notEqual(preview.plans[1].sampleDimensions, preview.plans[0].sampleDimensions);
  assert.match(preview.plans[1].sampleFileName, /高清留存-2.jpg$/);
  const blur = doc.frame.blur;
  doc.frame.blur++;
  photo.sourceRevision = "v2";
  assert.equal(frozen.jobs[1].request.items[0].document.frame.blur, blur);
  assert.equal(frozen.jobs[1].request.items[0].sourceRevision, "v1");
});

test("browsing alone leaves the project clean while changing picks makes it dirty", async () => {
  const base = { paths: ["a", "b"], activePath: "a", checkedPaths: ["b"] };
  const digest = await projectDigest(base);
  assert.equal(await projectDigest({ ...base, activePath: "b" }), digest);
  assert.notEqual(await projectDigest({ ...base, checkedPaths: [] }), digest);
});

test("old panel preferences remain readable, size limits apply to custom filmstrips", () => {
  const base = defaultUiPreferences();
  const restored = parseUiPreferences(JSON.stringify({ ...base, libraryVisible: true, filmstripHeight: 140 }));
  assert.equal(restored.libraryVisible, true);
  assert.equal(restored.filmstripHeight, 140);
  for (const filmstripHeight of [60, 193, 0, 79.1, "90"]) {
    assert.throws(() => parseUiPreferences(JSON.stringify({ ...base, filmstripHeight })));
  }
});

test("legacy recovery hashes migrate only when the old saved content is unchanged", async () => {
  const { migrateNavigationDigest } = await import("../src/project-files.ts");
  const { createHash } = await import("node:crypto");
  const clean = { activePath: "a", checkedPaths: ["a"], paths: ["a", "b"] };
  const savedDigest = createHash("sha256").update(JSON.stringify(clean)).digest("hex");
  const session = {
    ...clean,
    projectInfo: { id: "travel", name: "Travel", path: "travel.yingkuang.json", savedDigest },
  };
  const migrated = await migrateNavigationDigest(session);
  assert.equal(migrated.projectInfo.savedDigest, await projectDigest({ ...session, activePath: "b" }));
  const edited = { ...session, checkedPaths: ["b"] };
  assert.equal((await migrateNavigationDigest(edited)).projectInfo.savedDigest, savedDigest);
});
