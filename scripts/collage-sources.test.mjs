import test from "node:test";
import assert from "node:assert/strict";
import { createDefaultDocument } from "../src/editor-model.ts";
import { sourcePlan, printSize, planSheet } from "../src/collage/source-layout.ts";
import {
  contactSheetIssue,
  defaultContactSheet,
  formatPresets,
  buildContactSheetJobs,
} from "../src/contact-sheet.ts";
import { pageCapacity, captionHeight, pageCells } from "../src/collage/geometry.ts";
import { styles, presetLayout, grids } from "../src/collage/presets.ts";
const sizes = [
  { width: 1500, height: 1000 },
  { width: 600, height: 900 },
  { width: 800, height: 800 },
];
const layout = (sourceLayout, patch = {}) => ({
  ...defaultContactSheet(),
  margin: 0,
  gap: 0,
  sourceLayout,
  ...patch,
});

test("natural sheets match the shortest cross edge and preserve order, gap and margin pixels", () => {
  const horizontal = sourcePlan(layout("horizontal", { margin: 11, gap: 9 }), sizes);
  assert.equal(horizontal.layout.width, 1200 + 533 + 800 + 18 + 22);
  assert.equal(horizontal.layout.height, 822);
  assert.deepEqual(
    horizontal.boxes.map((b) => b.left),
    [11, 1220, 1762],
  );
  const vertical = sourcePlan(layout("vertical", { margin: 7, gap: 5 }), sizes);
  assert.equal(vertical.layout.width, 614);
  assert.equal(vertical.layout.height, 400 + 900 + 600 + 10 + 14);
  assert.deepEqual(
    vertical.boxes.map((b) => b.top),
    [7, 412, 1317],
  );
  const a = sourcePlan(layout("rows"), [sizes[0]]);
  assert.deepEqual(a.boxes, [{ left: 0, top: 0, width: 1500, height: 1000 }]);
  const b = sourcePlan(layout("rows"), [sizes[0], sizes[0]]);
  assert.equal(b.layout.width, 1500);
  assert.equal(b.layout.height, 2000);
});
test("every adaptive row meets its neighbours and never needs an upscaled photo", () => {
  for (const n of [1, 2, 3, 5, 8, 12, 24, 37, 90, 360, 1024]) {
    const frames = Array.from({ length: n }, (_, i) => sizes[i % 3]);
    for (const caption of [false, true]) {
      const adjusted = sourcePlan(layout("rows", { caption, gap: 3, margin: 18 }), frames);
      const { layout: l, boxes } = adjusted;
      assert.equal(adjusted.issue, "");
      assert.equal(contactSheetIssue(l), "");
      assert.ok(l.width * l.height <= 256_000_000);
      assert.equal(boxes.length, n);
      const text = captionHeight(l);
      boxes.forEach((b, i) => {
        assert.ok(b.width <= frames[i].width + 1 && b.height - text <= frames[i].height);
        assert.ok(Math.abs(((b.height - text) * frames[i].width) / frames[i].height - b.width) < 2);
        const prev = boxes[i - 1];
        if (!prev) {
          assert.equal(b.left, l.margin);
          assert.equal(b.top, l.margin);
        } else if (prev.top === b.top) {
          assert.equal(b.height, prev.height);
          assert.equal(b.left, prev.left + prev.width + l.gap);
        } else {
          assert.equal(b.left, l.margin);
          assert.equal(b.top, prev.top + prev.height + l.gap);
          assert.equal(prev.left + prev.width, l.width - l.margin);
        }
      });
      assert.equal(boxes.at(-1).top + boxes.at(-1).height, l.height - l.margin);
      assert.equal(boxes.at(-1).left + boxes.at(-1).width, l.width - l.margin);
    }
  }
});
test("adaptive sizing reads the latest crop, rotation and frame, and only constrains unsafe outputs", () => {
  const photo = {
    id: "x",
    width: 2400,
    height: 1600,
    crop: { x: 0, y: 0.1, width: 0.5, height: 0.75, rotation: 90 },
  };
  assert.deepEqual(printSize(photo), { width: 800, height: 1800 });
  const design = createDefaultDocument();
  Object.values(design.regions).forEach((r) => (r.enabled = false));
  design.frame.paddingX = 5;
  design.frame.paddingY = 10;
  delete design.frame.canvasRatio;
  const plan = planSheet(layout("rows", { useTemplate: true }), [photo], { x: design });
  assert.equal(plan.layout.width, 880);
  assert.equal(plan.layout.height, 1960);
  design.frame.paddingY = 0;
  assert.equal(planSheet(layout("rows", { useTemplate: true }), [photo], { x: design }).layout.height, 1800);
  const many = Array(7).fill({ width: 6000, height: 4000 });
  const huge = sourcePlan(layout("horizontal"), many);
  assert.deepEqual(huge.original, { width: 42000, height: 4000 });
  assert.equal(huge.layout.width, 30000);
  assert.equal(huge.layout.height, 2857);
  const safe = sourcePlan(layout("rows"), Array(40).fill({ width: 6000, height: 4000 }));
  assert.ok(safe.original && safe.layout.width * safe.layout.height <= 256_000_000);
  assert.match(sourcePlan(layout("horizontal", { gap: 200 }), Array(350).fill(sizes[0])).issue, /间隔/);
});
test("all fixed layouts tile the paper without overlaps, including incomplete final pages", () => {
  for (const [style] of styles)
    for (let n = 1; n <= 36; n++) {
      const l = {
        ...defaultContactSheet(),
        ...presetLayout(style, n),
        margin: 17,
        gap: 7,
        width: 3341,
        height: 2497,
      };
      assert.equal(contactSheetIssue(l), "", style);
      const cap = pageCapacity(l);
      for (const count of new Set([Math.min(cap, n), n % cap || cap])) {
        const boxes = pageCells(l, Array(count).fill(undefined));
        assert.equal(boxes.length, count);
        boxes.forEach((b, i) => {
          assert.ok(
            b.left >= 17 &&
              b.top >= 17 &&
              b.width >= 64 &&
              b.height >= 64 &&
              b.left + b.width <= l.width - 17 &&
              b.top + b.height <= l.height - 17,
            style + " " + n,
          );
          for (const a of boxes.slice(0, i))
            assert.ok(
              a.left + a.width + 7 <= b.left ||
                b.left + b.width + 7 <= a.left ||
                a.top + a.height + 7 <= b.top ||
                b.top + b.height + 7 <= a.top,
              style + " " + n,
            );
        });
      }
    }
  for (const grid of grids) assert.equal(contactSheetIssue({ ...defaultContactSheet(), ...grid }), "");
  for (const [label, width, height] of formatPresets)
    assert.equal(contactSheetIssue({ ...defaultContactSheet(), width, height }), "", label);
});
test("a source-sized job sends the same explicit cells and a unique page suffix without pagination", () => {
  const many = Array.from({ length: 48 }, (_, i) => ({ ...sizes[i % 3], id: "x" + i, path: i + ".jpg" }));
  const plan = sourcePlan(layout("rows"), many);
  const docs = many.map((photo) => ({ path: photo.path, document: createDefaultDocument(), overrides: {} }));
  assert.throws(() => buildContactSheetJobs(docs, {}, plan.layout), /选片/);
  const job = buildContactSheetJobs(docs, {}, plan.layout, {
    boxes: plan.boxes,
    marks: [],
    placements: [],
    suffix: "-01-Portfolio",
  })[0];
  assert.equal(job.request.items.length, 1);
  const page = job.request.items[0];
  assert.equal(page.outputSuffix, "-01-Portfolio-001");
  assert.deepEqual(
    page.contactSheet.layout.cells.map(({ left, top, width, height }) => ({ left, top, width, height })),
    plan.boxes,
  );
});
