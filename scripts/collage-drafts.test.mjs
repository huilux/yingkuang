import test from "node:test";
import assert from "node:assert/strict";
import { defaultContactSheet } from "../src/contact-sheet.ts";
import {
  captureCollage,
  nextDraftName,
  packLibrary,
  unpackLibrary,
  readCollage,
  draftSuffix,
  validTitle,
} from "../src/collage/library.ts";
import { newMark } from "../src/collage/geometry.ts";
import { captureWorkspaceSnapshot } from "../src/workspace-snapshot.ts";
import { parseSession, relocateSessionPaths } from "../src/session-storage.ts";
import { createPhotoProject, projectDigest, parsePhotoProject } from "../src/project-files.ts";
import { resolveProjectLocations } from "../src/project-migration.ts";
import { createDefaultDocument } from "../src/editor-model.ts";
const photos = ["a", "b", "c"].map((id, i) => ({
  id,
  path: "/session/" + id + ".jpg",
  fileName: id + ".jpg",
  width: 1300 + i,
  height: 900,
  metadata: { camera: "private-camera" },
  profile: { signatureDataUrl: "data:image/png;base64,PAYLOAD" },
  thumbnailDataUrl: "data:image/jpeg;base64,THUMB",
}));
const placement = { x: 0.6, y: 0.75, fit: "cover", zoom: 1.3 };
const initial = {
  range: "all",
  ids: ["b", "a"],
  placements: { a: placement },
  layout: { ...defaultContactSheet(), sourceLayout: "rows", gap: 14 },
  marks: [newMark("type", "Together"), newMark("photo", "", true)],
};
const sets = { all: photos, selected: [photos[0]], hiddenSelected: 0 };
function fixture() {
  const first = captureCollage("one", "组图 A", structuredClone(initial), sets);
  const second = captureCollage("two", "组图 B", { ...initial, ids: ["a", "c"] }, sets);
  const library = { entries: [first, second], current: "two" };
  const workspace = {
    photos,
    checkedIds: ["a"],
    documents: { a: createDefaultDocument() },
    activeId: "a",
    activePath: photos[0].path,
    saved: { paths: [] },
    missingPhotos: [],
    templateByPhoto: {},
    exportSettings: {},
    referenceEpoch: 0,
    collageLibrary: library,
  };
  return { library, workspace, snapshot: captureWorkspaceSnapshot(workspace) };
}

test("a project carries only ordered source indices, placements and editable collage properties", async () => {
  const { snapshot } = fixture();
  assert.deepEqual(
    snapshot.collages[0].members.map((item) => item.photo),
    [1, 0],
  );
  const serialized = JSON.stringify(snapshot);
  assert.doesNotMatch(serialized, /private-camera|PAYLOAD|THUMB/);
  assert.ok(!JSON.stringify(snapshot.collages).includes("/session/"));
  const restored = unpackLibrary(parseSession(serialized));
  assert.equal(restored.current, "two");
  assert.equal(restored.entries[0].marks[0].customValue, "Together");
  const project = createPhotoProject(snapshot, "Project", "p");
  assert.equal(project.session.activeCollage, "two");
  assert.equal(project.session.collages.length, 2);
  const reopened = parsePhotoProject(JSON.stringify(project));
  assert.deepEqual(
    JSON.parse(JSON.stringify(reopened.session.collages)),
    JSON.parse(JSON.stringify(snapshot.collages)),
  );
  const selected = await projectDigest(snapshot);
  assert.equal(selected, await projectDigest({ ...snapshot, activeCollage: "one" }));
  const edit = structuredClone(snapshot);
  edit.collages[1].name = "New name";
  assert.notEqual(selected, await projectDigest(edit));
  assert.equal(parseSession('{"paths":[]}').collages, undefined);
});

test("photos moving, portable copies and library reordering follow paths, never stale asset IDs", () => {
  const { library, snapshot } = fixture();
  const sourceOrder = [photos[1].path, photos[2].path, photos[0].path];
  const packed = packLibrary(library, sourceOrder);
  assert.deepEqual(
    packed.collages[0].members.map((m) => m.photo),
    [0, 2],
  );
  const relocated = relocateSessionPaths(snapshot, [{ oldPath: photos[1].path, newPath: "/moved/r.jpg" }]);
  const renewed = unpackLibrary(relocated).entries[0];
  assert.equal(renewed.members[0].photo, "/moved/r.jpg");
  const map = new Map([
    ["/moved/r.jpg", { ...photos[1], id: "NEW", crop: { x: 0, y: 0, width: 0.5, height: 1 } }],
    [photos[0].path, { ...photos[0], id: "NEW-A" }],
  ]);
  const live = readCollage(renewed, map);
  assert.deepEqual(live.draft.ids, ["NEW", "NEW-A"]);
  assert.deepEqual(live.draft.placements["NEW-A"], placement);
  assert.equal(live.photos[0].crop.width, 0.5);
  const relative = { ...snapshot, paths: ["photos/one.jpg", "photos/two.jpg", "photos/three.jpg"] };
  const migrated = resolveProjectLocations(
    createPhotoProject(relative, "Portable", "p"),
    "/tmp/session/work.yingkuang.json",
  );
  assert.equal(unpackLibrary(migrated.session).entries[0].members[0].photo, "/tmp/session/photos/two.jpg");
});

test("missing or explicitly removed originals keep a broken slot until repaired", () => {
  const { library } = fixture();
  const paths = [photos[0].path, photos[2].path];
  const reduced = { paths, ...packLibrary(library, paths) };
  assert.equal(reduced.collages[0].members[0].photo, null);
  const result = readCollage(
    unpackLibrary(parseSession(JSON.stringify(reduced))).entries[0],
    new Map(photos.map((p) => [p.path, p])),
  );
  assert.equal(result.missing, 1);
  assert.deepEqual(result.draft.ids, ["a"]);
});

test("unknown fields cannot inject images or unreadable source indices", () => {
  const { snapshot } = fixture();
  const change = (fn) => {
    const r = structuredClone(snapshot);
    fn(r.collages[0], r);
    return () => parseSession(JSON.stringify(r));
  };
  for (const edit of [
    (s) => {
      s.members[0].photo = 3;
    },
    (s) => {
      s.members[1].photo = s.members[0].photo;
    },
    (s) => {
      s.members[1].placement.x = 5;
    },
    (s) => {
      s.members[1].placement.zoom = 20;
    },
    (s) => {
      s.marks[1].customValue = "data:image/png;base64,LEAK";
    },
    (s) => {
      s.layout.pattern = "not-real";
    },
    (s) => {
      s.name = "../bad";
    },
    (s) => {
      s.id = "two";
    },
    (s) => {
      s.marks[0].fontSize = NaN;
    },
    (s) => {
      s.layout.sourceLayout = "wild";
    },
    (s) => {
      s.members = [];
    },
    (s) => {
      s.marks[0].x = -1;
    },
  ])
    assert.throws(change(edit));
  const clean = change((s) => {
    s.extra = "LEAK";
    s.layout.cells = "LEAK";
    s.members[1].placement.data = "LEAK";
    s.marks[0].profile = "LEAK";
  })();
  assert.ok(!JSON.stringify(clean).includes("LEAK"));
  assert.equal(nextDraftName([{ name: "拼图 01" }]), "拼图 02");
  assert.equal(nextDraftName([{ name: "封面 副本" }], "封面"), "封面 副本 2");
  assert.equal(validTitle("a/b"), false);
  assert.notEqual(draftSuffix("同名", 0), draftSuffix("同名", 1));
});
