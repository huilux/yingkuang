import test from "node:test";
import assert from "node:assert/strict";
import { createDefaultDocument } from "../src/editor-model.ts";
import { buildContactSheetJobs, defaultContactSheet, contactSheetIssue } from "../src/contact-sheet.ts";
import {
  captionHeight,
  gridFor,
  pageCapacity,
  pageCells,
  panPlacement,
  photoBounds,
  swapCells,
  newMark,
} from "../src/collage/geometry.ts";
import { rememberCollage, resumeCollage } from "../src/collage/memory.ts";
import { retryExportRequest } from "../src/export-workflow.ts";

const assertCells = (layout, count) => {
  const cells = pageCells(layout, Array.from({ length: count }));
  const { width, height, margin, gap } = layout;
  for (const [i, a] of cells.entries()) {
    assert.ok(a.width >= 64 && a.height - captionHeight(layout) >= 64);
    assert.ok(
      a.left >= margin &&
        a.top >= margin &&
        a.left + a.width <= width - margin &&
        a.top + a.height <= height - margin,
    );
    for (const b of cells.slice(0, i)) {
      assert.ok(
        a.left >= b.left + b.width + gap ||
          b.left >= a.left + a.width + gap ||
          a.top >= b.top + b.height + gap ||
          b.top >= a.top + a.height + gap,
      );
    }
  }
  return cells;
};
test("all small batches fit one balanced sheet, including odd pixel edges and captions", () => {
  for (let count = 1; count <= 36; count++) {
    const layout = {
      ...defaultContactSheet(),
      ...gridFor(count),
      width: 2399,
      height: 1801,
      gap: 17,
      margin: 53,
      caption: true,
    };
    assert.ok(pageCapacity(layout) >= count);
    const cells = assertCells(layout, count);
    const rows = new Map();
    cells.forEach((cell) => rows.set(cell.top, (rows.get(cell.top) ?? 0) + 1));
    assert.ok(Math.max(...rows.values()) - Math.min(...rows.values()) <= 1);
    const last = cells[cells.length - 1];
    assert.equal(last.left + last.width, layout.width - layout.margin);
    assert.equal(last.top + last.height, layout.height - layout.margin);
  }
  const many = gridFor(1000);
  assert.equal(pageCapacity(many), 20);
});
test("asymmetric layouts use a continuous lead share and safely handle the last page", () => {
  for (const pattern of ["left", "top"])
    for (const lead of [30, 49, 58, 70]) {
      const layout = {
        ...defaultContactSheet(),
        columns: pattern === "left" ? 2 : 4,
        rows: pattern === "left" ? 4 : 2,
        lead,
        pattern,
      };
      assert.equal(pageCapacity(layout), 5);
      const [first] = assertCells(layout, 5);
      const long = pattern === "top" ? "height" : "width";
      assert.equal(first[long], Math.round(((layout[long] - layout.gap - 2 * layout.margin) * lead) / 100));
      assert.equal(assertCells(layout, 1)[0][long], layout[long] - layout.margin * 2);
      assert.ok(contactSheetIssue({ ...layout, lead: 72 }));
    }
});
test("dragging pans in screen direction and clamps to the usable crop or padding axis", () => {
  const source = { width: 400, height: 800 };
  const [cell] = pageCells({ ...defaultContactSheet(), rows: 1, columns: 1 }, [undefined]);
  const cover = photoBounds(cell, 0, source);
  assert.equal(panPlacement(cell, cover, -200, 200).x, 0.5);
  assert.ok(panPlacement(cell, cover, 0, 200).y < 0.5);
  assert.equal(panPlacement(cell, cover, 0, 1e6).y, 0);
  const fit = { ...cell, fit: "contain", zoom: 0.7 };
  const box = photoBounds(fit, 0, source);
  assert.ok(panPlacement(fit, box, 100, 0).x > 0.5);
  assert.equal(panPlacement(fit, box, -1e6, 0).x, 0);
  assert.deepEqual(swapCells(["a", "b", "c"], 0, 2), ["c", "b", "a"]);
});
test("collage snapshots freeze page lettering and positions and never emit empty text or private metadata", () => {
  const layout = { ...defaultContactSheet(), pattern: "left", columns: 2, rows: 2, lead: 63 };
  const children = Array.from({ length: 5 }, (_, i) => ({
    path: "/" + i + ".jpg",
    document: createDefaultDocument(),
    overrides: {},
    sourceRevision: "s" + i,
  }));
  const originals = JSON.stringify(children);
  const settings = { format: "jpeg", range: "all", metadata: "supported", includeGps: true, targetKb: 300 };
  const edit = {
    marks: [
      newMark("empty", "   "),
      newMark("label", "Entire page"),
      { ...newMark("hidden", "Hidden"), visible: false },
    ],
    placements: [{ x: 0.2, y: 0.8, zoom: 2, fit: "cover" }],
  };
  const [{ request }] = buildContactSheetJobs(children, settings, layout, edit);
  assert.equal(request.items.length, 2);
  assert.equal(request.settings.metadata, "none");
  assert.equal(request.settings.includeGps, false);
  assert.equal(request.settings.targetKb, undefined);
  edit.placements[0].x = 0.9;
  edit.marks[1].customValue = "changed";
  assert.equal(request.items[0].contactSheet.layout.cells[0].x, 0.2);
  for (const page of request.items) {
    assert.equal(page.document.layers.length, 1);
    assert.equal(page.document.layers[0].customValue, "Entire page");
    assert.equal(page.contactSheet.items[0].document.layers.length, 0);
    assert.equal(page.contactSheet.layout.overlay, true);
  }
  const retry = retryExportRequest(request, new Set(["/3.jpg"]));
  assert.equal(retry.items.length, 1);
  assert.equal(retry.items[0].contactSheet.startIndex, 3);
  assert.equal(retry.items[0].outputSuffix, "-拼图-002");
  assert.equal(JSON.stringify(children), originals);
  assert.throws(
    () =>
      buildContactSheetJobs(children, settings, layout, { ...edit, marks: [newMark("signature", "", true)] }),
    /签名/,
  );
});
test("changing selections offers the old composition explicitly without adding hidden files, removed sources invalidate it", () => {
  const all = ["a", "b", "c"].map((id) => ({ id }));
  const source = { all, selected: all.slice(0, 2), filtered: all.slice(1) };
  const draft = {
    range: "filtered",
    marks: [newMark("a", "Photographer")],
    placements: {},
    layout: defaultContactSheet(),
  };
  const saved = rememberCollage(source, draft);
  assert.equal(resumeCollage(source, saved).auto, true);
  assert.equal(resumeCollage({ ...source, selected: all }, saved).auto, false);
  const resumed = resumeCollage({ ...source, filtered: all.slice(0, 1) }, saved);
  assert.equal(resumed.auto, false);
  assert.deepEqual(resumed.draft.ids, ["b", "c"]);
  assert.equal(resumeCollage({ ...source, all: all.slice(0, 1) }, saved), undefined);
});
