import test from "node:test";
import assert from "node:assert/strict";
import { builtInTemplates, calculateGeometry, layerPosition, resolveLayerText } from "../src/editor-model.ts";
import { applyTemplateMode, sameLayoutValue } from "../src/template-layout.ts";
import { fitTextBlock } from "../src/text-options.ts";
import { isGraphicSource, graphicLayerDimensions } from "../src/layer-graphics.ts";
import { arrangeSelection, moveSelection } from "../src/selection-model.ts";
import {
  commitArrangement,
  layoutIssues,
  editableLayout,
  measureDocumentLayers,
  releaseLayoutRules,
  resolveDocumentLayout,
  setDistributionRange,
} from "../src/document-layout.ts";
import { marginTextIssues } from "../src/margin-text.ts";
import { isValidEditorDocument } from "../src/builtin-template-catalog.ts";

const templates = builtInTemplates();
const template = (id) => templates.find((t) => t.id === id);
const source = (id) => structuredClone(template(id).layouts.landscape);
const photo = { width: 1500, height: 1000, metadata: { capturedAt: "2026:12:17 16:38:52" } };
const square = { ...photo, width: 1000 };
const measure = (layer, text) =>
  isGraphicSource(layer.source)
    ? graphicLayerDimensions(layer)
    : fitTextBlock(text, layer, (str) => str.length * layer.fontSize * 0.55);
const render = (doc, image = photo) => resolveDocumentLayout(doc, image, measure);
const edit = (doc, image = photo) => editableLayout(doc, render(doc, image));
const note = () =>
  applyTemplateMode(source("solid-white"), template("curated-film-polaroid"), photo, "layers");
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-6, x + " != " + y);

function align(doc, image, ids, action, reference) {
  const display = render(doc, image);
  const next = structuredClone(editableLayout(doc, display));
  const geometry = calculateGeometry(image, display);
  const measured = measureDocumentLayers(display, image, measure, ids);
  const patches = arrangeSelection(action, reference, measured, display.layers, geometry, display.regions);
  commitArrangement(next, patches, action, reference, geometry, display, (doc) => render(doc, image));
  return next;
}

for (const action of ["left", "right", "center-x"])
  test("fitted selection remains stable after " + action + ", unrelated edits, restore and export", () => {
    let doc = align(note(), photo, ["title", "date"], action, "selection");
    const first = render(doc);
    for (let i = 0; i < 10; i++) {
      doc = structuredClone(edit(doc));
      doc.layers.forEach((l) => (l.opacity = 0.99 - i * 0.01));
      const next = render(doc);
      next.layers.forEach((l, j) => near(l.x, first.layers[j].x));
      assert.deepEqual(
        doc.layers.map((l) => l.fontSize),
        [60, 20],
      );
      assert.ok(sameLayoutValue(render(edit(doc)), next));
      assert.ok(sameLayoutValue(render(next), next));
    }
  });

test("range edits use the fitted center and depend on the final percentage only", () => {
  function change(doc, ratio) {
    const next = structuredClone(edit(doc));
    assert.ok(
      setDistributionRange(next, photo, ["title", "date"], "y", { reference: "canvas", ratio }, measure),
    );
    const fitted = render(next);
    assert.deepEqual(marginTextIssues(fitted, photo, measure), []);
    assert.ok(sameLayoutValue(fitted, render(fitted)));
    assert.ok(sameLayoutValue(fitted, render(edit(next))));
    return next;
  }
  const single = change(note(), 0.04);
  const sequence = [0.036, 0.038, 0.039, 0.04].reduce(change, note());
  assert.ok(sameLayoutValue(render(single), render(sequence)));
  near(sequence.distributions[0].range.anchor, 1051.5 / 1080);
});

for (const [id, layerId] of [
  ["curated-editorial-pantone-card", "swatches"],
  ["curated-editorial-pantone-card", "rule"],
  ["curated-editorial-zine-cover", "top-bar"],
]) {
  test("repeated centering keeps the width constraint on " + layerId, () => {
    const original = source(id);
    const aligned = align(original, square, [layerId], "center-x", "photo");
    assert.ok(sameLayoutValue(render(original, square), render(aligned, square)));
    assert.equal(aligned.alignments.find((a) => a.layerIds.includes(layerId)).maxWidthRatio, 1);
  });
}

for (const id of ["wm-003", "wm-004"]) {
  function move(doc, frame, filter) {
    const before = render(doc, frame);
    const next = structuredClone(editableLayout(doc, before));
    const geometry = calculateGeometry(frame, before);
    const patches = moveSelection(before.layers.filter(filter), geometry, { x: 1, y: 0 });
    releaseLayoutRules(next, patches, geometry, before);
    for (const p of patches)
      Object.assign(
        next.layers.find((l) => l.id === p.id),
        p.patch,
      );
    const after = render(next, frame);
    assert.ok(isValidEditorDocument(next));
    return { before, next, after, geometry };
  }
  test(id + " preserves both row anchors on a one-unit nudge with missing metadata", () => {
    const frame = { ...square, metadata: { ...photo.metadata, make: "SONY", iso: "ISO125" } };
    const { before, after, geometry } = move(source(id), frame, () => true);
    for (const k of ["brand", "iso", "capturedDate", "capturedTime"]) {
      const x = (d) =>
        layerPosition(
          d.layers.find((l) => l.id === k),
          geometry,
        ).x;
      near(x(after) - x(before), 1);
    }
  });
  test(id + " moving the maker leaves locked exposure and the date in place", () => {
    const doc = source(id);
    const frame = {
      ...square,
      metadata: {
        ...photo.metadata,
        make: "OM DIGITAL SOLUTIONS",
        model: "OM-1MarkII",
        iso: "ISO102400",
        aperture: "f/5.6",
        focalLength: "500mm",
        shutter: "1/32000s",
      },
    };
    for (const layer of doc.layers) if (layer.groupId === "exposure") layer.locked = true;
    const { before, next, after, geometry } = move(doc, frame, (l) => l.groupId === "maker");
    next.layers.forEach((layer, i) => {
      assert.equal(layer.fontSize, doc.layers[i].fontSize);
      near(after.layers[i].fontSize, before.layers[i].fontSize);
      near(
        layerPosition(after.layers[i], geometry).x - layerPosition(before.layers[i], geometry).x,
        layer.groupId === "maker" ? 1 : 0,
      );
    });
    assert.ok(sameLayoutValue(render(JSON.parse(JSON.stringify(next)), frame), after));
  });
}

test("minimum type sizes cannot silently overflow a shared row", async () => {
  const { layoutIssues } = await import("../src/document-layout.ts");
  const doc = source("curated-editorial-zine-cover");
  const profile = { ...square, metadata: { ...photo.metadata, model: "W".repeat(36), lens: "W".repeat(36) } };
  const wide = (l, t) =>
    isGraphicSource(l.source) ? graphicLayerDimensions(l) : fitTextBlock(t, l, (s) => s.length * l.fontSize);
  for (const layer of doc.layers.filter((l) => l.source === "model" || l.source === "lens")) {
    layer.textOptions = { maxWidth: 46, minFontSize: 10.5 };
  }
  const resolved = resolveDocumentLayout(doc, profile, wide);
  assert.ok(layoutIssues(resolved, profile, wide).some((issue) => issue.message.includes("超出可用宽度")));
  const short = { ...profile, metadata: { ...profile.metadata, model: "X2D" } };
  const fitted = resolveDocumentLayout(doc, short, wide);
  assert.deepEqual(layoutIssues(fitted, short, wide), []);
});

test("a detached width constraint is validated and survives template serialization", async () => {
  const { prepareOfficialCatalog } = await import("../src/official-templates.ts");
  const tpl = structuredClone(template("wm-003"));
  const doc = tpl.layouts.landscape;
  const item = doc.alignments.find((r) => r.layerIds.includes("iso"));
  item.fitOnlyGap = 16;
  assert.ok(isValidEditorDocument(doc));
  const catalog = prepareOfficialCatalog([tpl], tpl.id, "fit-only-test", 100);
  assert.deepEqual(catalog.templates[0].layouts.landscape.alignments, doc.alignments);
  for (const gap of [-1, 201, "16", NaN]) {
    item.fitOnlyGap = gap;
    assert.equal(isValidEditorDocument(doc), false);
  }
  item.fitOnlyGap = 16;
  delete item.maxWidthRatio;
  assert.equal(isValidEditorDocument(doc), false);
});

test("a capsule centers the only surviving value even on a panoramic canvas", () => {
  for (const metadata of [{ iso: "ISO12800" }, { focalLength: "600mm" }]) {
    const wide = { ...photo, width: 2400, metadata };
    const doc = render(source("curated-blur-dual-pill"), wide);
    const value = doc.layers.find((l) => l.source === Object.keys(metadata)[0]);
    const pill = doc.layers.find((l) => l.id === "pill");
    near(value.x, pill.x);
  }
});

const longBody = {
  ...square,
  metadata: {
    ...square.metadata,
    make: "OM Digital Solutions",
    model: "OM-1MarkII",
    focalLength: "500mm",
    aperture: "f/5.6",
    shutter: "1/32000s",
    iso: "ISO51200",
  },
};

function nudge(doc, photo, ids, x = 1) {
  const display = render(doc, photo);
  const next = structuredClone(editableLayout(doc, display));
  const geometry = calculateGeometry(photo, display);
  const patches = moveSelection(
    display.layers.filter((l) => ids.includes(l.id)),
    geometry,
    { x, y: 0 },
  );
  releaseLayoutRules(next, patches, geometry, display, (doc) => render(doc, photo));
  for (const { id, patch } of patches)
    Object.assign(
      next.layers.find((l) => l.id === id),
      patch,
    );
  assert.ok(isValidEditorDocument(next));
  return next;
}

function stable(doc, photo) {
  assert.ok(isValidEditorDocument(doc));
  const screen = render(doc, photo);
  const stored = JSON.parse(JSON.stringify(editableLayout(doc, screen)));
  assert.ok(isValidEditorDocument(stored));
  assert.ok(sameLayoutValue(screen, render(stored, photo)));
  return screen;
}

for (const action of ["top", "bottom", "center-y"])
  test(action + " alignment retains the pre-fit selection on both axes", () => {
    const doc = note();
    doc.regions.bottom.extra = 1;
    Object.assign(doc.layers[0], { customValue: "Hi", x: 0.72, y: 0.6, fontSize: 30 });
    let next = align(doc, photo, ["title", "date"], action, "selection");
    const first = stable(next, photo);
    for (let i = 0; i < 4; i++) {
      next = structuredClone(edit(next));
      next.layers[0].opacity -= 0.02;
      stable(next, photo).layers.forEach((l, j) => {
        near(l.y, first.layers[j].y);
        near(l.fontSize, first.layers[j].fontSize);
      });
    }
  });

for (const id of ["wm-003", "wm-004"])
  test(id + " aligning only the maker preserves the locked group's size and position", async () => {
    const { layoutIssues } = await import("../src/document-layout.ts");
    const { prepareOfficialCatalog } = await import("../src/official-templates.ts");
    const tpl = structuredClone(template(id));
    const doc = tpl.layouts.landscape;
    for (const l of doc.layers) if (l.groupId === "exposure") l.locked = true;
    const frame = { ...longBody, metadata: { ...longBody.metadata, model: "", iso: "ISO102400" } };
    const before = render(doc, frame);
    const next = align(doc, frame, ["brand", "divider"], "left", "photo");
    const after = stable(next, frame);
    for (const [j, l] of after.layers.entries())
      if (l.locked) {
        near(l.fontSize, before.layers[j].fontSize);
        near(l.x, before.layers[j].x);
        near(next.layers[j].fontSize, doc.layers[j].fontSize);
      }
    assert.deepEqual(layoutIssues(after, frame, measure), []);
    tpl.layouts.landscape = next;
    const exported = prepareOfficialCatalog([tpl], id, "align-test", 101).templates[0].layouts.landscape;
    assert.ok(sameLayoutValue(render(exported, frame), after));
    const repeat = align(next, frame, ["brand", "divider"], "left", "photo");
    assert.ok(sameLayoutValue(repeat, next));
  });

test("a range inside a fitted row reserves its own span without stranding neighbours", async () => {
  const { layoutIssues } = await import("../src/document-layout.ts");
  const { selectedRange } = await import("../src/distribution-rules.ts");
  const { prepareOfficialCatalog } = await import("../src/official-templates.ts");
  const tpl = structuredClone(template("wm-006"));
  const doc = tpl.layouts.landscape;
  const ids = ["iso", "focalLength", "aperture", "shutter"];
  const original = structuredClone(doc);
  const change = (ratio) =>
    setDistributionRange(doc, longBody, ids, "x", ratio ? { ratio, reference: "canvas" } : null, measure);
  assert.ok(change(0.4));
  const after = stable(doc, longBody);
  assert.deepEqual(layoutIssues(after, longBody, measure), []);
  const geometry = calculateGeometry(longBody, doc);
  const boxes = measureDocumentLayers(after, longBody, measure, ids).map((item) => item.bounds);
  near(boxes.at(-1).x + boxes.at(-1).width - boxes[0].x, geometry.width * 0.4);
  assert.equal(selectedRange(doc, ids, "x").ratio, 0.4);
  assert.deepEqual(
    doc.layers.map((l) => l.fontSize),
    original.layers.map((l) => l.fontSize),
  );
  const saved = prepareOfficialCatalog([tpl], tpl.id, "range-test", 102).templates[0].layouts.landscape;
  assert.ok(sameLayoutValue(after, render(saved, longBody)));
  const row = saved.distributions.find((r) => r.sections);
  for (const patch of [
    { offsets: [0] },
    { sections: [{ ...row.sections[0], layerIds: ["shutter", "brand"] }] },
    { sections: [...row.sections, ...row.sections] },
    { free: { span: 0.3, anchor: 0.1 } },
  ]) {
    const copy = structuredClone(saved);
    Object.assign(
      copy.distributions.find((r) => r.sections),
      patch,
    );
    assert.equal(isValidEditorDocument(copy), false);
  }
  assert.ok(change(0.96));
  assert.ok(layoutIssues(render(doc, longBody), longBody, measure).some((i) => i.message.includes("所在行")));
  assert.ok(change(null));
  assert.ok(sameLayoutValue(render(original, longBody), stable(doc, longBody)));
});

test("a single moved value never reveals unused or manually hidden separator dots", async () => {
  const { isDistributionSeparator, layoutIssues } = await import("../src/document-layout.ts");
  const doc = source("curated-blur-dual-pill");
  const frame = { ...square, metadata: { iso: "ISO125" } };
  doc.layers.find((l) => l.id === "sep-2").visible = false;
  const start = render(doc, frame).layers.find((l) => l.id === "iso").x;
  const next = nudge(doc, frame, ["iso"]);
  const single = stable(next, frame);
  assert.equal(single.layers.filter((l) => isDistributionSeparator(l) && l.visible).length, 0);
  near((single.layers.find((l) => l.id === "iso").x - start) * calculateGeometry(frame, doc).width, 1);
  const complete = stable(next, longBody);
  assert.deepEqual(
    complete.layers.filter((l) => isDistributionSeparator(l) && l.visible).map((l) => l.id),
    ["sep-1", "sep-3"],
  );
  assert.deepEqual(layoutIssues(complete, longBody, measure), []);
  const off = nudge(next, longBody, ["iso"], 600);
  assert.ok(layoutIssues(stable(off, longBody), longBody, measure).some((issue) => issue.layerId === "iso"));
});

test("a brand nudge followed by filling in EXIF reflows the previously absent values", async () => {
  const { layoutIssues } = await import("../src/document-layout.ts");
  const frame = { ...square, metadata: { make: "SONY" } };
  const next = nudge(source("wm-003"), frame, ["brand", "divider"]);
  assert.equal(stable(next, frame).layers.find((l) => l.id === "divider").visible, false);
  const full = stable(next, longBody);
  assert.equal(full.layers.find((l) => l.id === "divider").visible, true);
  assert.deepEqual(layoutIssues(full, longBody, measure), []);
});

test("releasing a row preserves the visual order when the shutter becomes wider", async () => {
  const { layoutIssues } = await import("../src/document-layout.ts");
  const frame = { ...square, metadata: { focalLength: "60mm", aperture: "f/5.6", shutter: "1s" } };
  const doc = structuredClone(edit(source("curated-blur-dual-pill"), frame));
  const ids = doc.distributions[0].layerIds;
  assert.ok(setDistributionRange(doc, frame, ids, "x", null, measure));
  const updated = { ...frame, metadata: { ...frame.metadata, shutter: "1/32000s" } };
  const after = stable(doc, updated);
  assert.deepEqual(layoutIssues(after, updated, measure), []);
  const boxes = measureDocumentLayers(after, updated, measure, ids);
  assert.deepEqual(
    boxes.map((b) => b.id),
    ids.slice(0, 5),
  );
  for (const [i, item] of boxes.entries())
    if (i) assert.ok(item.bounds.x >= boxes[i - 1].bounds.x + boxes[i - 1].bounds.width + 3.99);
});

test("deleting one member retains the row, its manual offsets and separator pruning", async () => {
  const { pruneLayoutRules, isDistributionSeparator } = await import("../src/document-layout.ts");
  const doc = nudge(source("curated-blur-dual-pill"), longBody, ["iso"]);
  doc.layers = doc.layers.filter((l) => l.id !== "shutter");
  pruneLayoutRules(doc);
  const next = stable(doc, longBody);
  assert.deepEqual(
    next.layers.filter((l) => l.visible && isDistributionSeparator(l)).map((l) => l.id),
    ["sep-1", "sep-2"],
  );
  near(next.distributions[0].offsets.at(-1), 1);
});

test("partial batch position sync respects locks and copies only selected row offsets", async () => {
  const { synchronizeDocument, defaultBatchSyncOptions } = await import("../src/batch-sync.ts");
  const original = source("wm-003");
  const target = structuredClone(original);
  for (const l of target.layers) if (l.groupId === "exposure") l.locked = true;
  const ids = ["brand", "divider"];
  const moved = nudge(original, longBody, ids);
  const result = synchronizeDocument(moved, target, {
    ...defaultBatchSyncOptions(),
    position: true,
    layerIds: ids,
  }).document;
  const next = stable(result, longBody);
  const expected = render(moved, longBody);
  next.layers.forEach((layer, i) => {
    near(layer.x, expected.layers[i].x);
    near(layer.fontSize, expected.layers[i].fontSize);
  });
  assert.ok(next.distributions.some((rule) => rule.offsets));
  assert.ok(!target.distributions.some((rule) => rule.offsets));
});

test("vector dots have a square advance and a two-pixel physical diameter", async () => {
  const { paintGraphicLayer, isValidShapeOptions } = await import("../src/layer-graphics.ts");
  const dot = source("curated-dark-obsidian-gold").layers.find((l) => l.id === "sep-2");
  assert.equal(dot.shapeOptions.kind, "dot");
  assert.ok(isValidShapeOptions(dot.shapeOptions));
  for (const change of [{ height: 9 }, { fullWidth: true }, { width: 0, height: 0 }])
    assert.equal(isValidShapeOptions({ ...dot.shapeOptions, ...change }), false);
  const { width, height } = graphicLayerDimensions(dot);
  for (const scale of [0.1, 0.45, 1, 3]) {
    let circle;
    const ctx = {
      beginPath() {},
      arc(x, y, r) {
        circle = { x, y, r };
      },
      fill() {},
      getTransform: () => ({ a: 0, b: scale }),
    };
    paintGraphicLayer(ctx, dot);
    near(circle.x, width / 2);
    near(circle.y, height / 2);
    near(circle.r * 2 * scale, Math.max(width * scale, 2));
    paintGraphicLayer(ctx, dot, [], 0.2);
    near(circle.r, 5);
    assert.deepEqual(graphicLayerDimensions(dot), { width, height });
  }
});

test("a detached width budget permits a new position but rejects competing budgets", () => {
  const doc = source("wm-003");
  const rule = doc.alignments.find((r) => r.layerIds.includes("iso"));
  rule.fitOnlyGap = 16;
  const position = { action: "left", reference: "photo", layerIds: ["brand", "divider"] };
  doc.alignments.push(position);
  assert.ok(isValidEditorDocument(doc));
  position.maxWidthRatio = 0.2;
  assert.equal(isValidEditorDocument(doc), false);
});

const sony = {
  ...photo,
  metadata: {
    ...photo.metadata,
    make: "SONY",
    model: "ILCE-7M4",
    camera: "ILCE-7M4",
    lens: "FE 50mm F1.4 GM",
    focalLength: "60mm",
    aperture: "f/5.6",
    shutter: "1/60s",
    iso: "ISO125",
  },
};
const exposure = ["focalLength", "aperture", "shutter", "iso"];
const maker = ["brand", "divider"],
  timestamp = ["capturedDate", "capturedTime"];
const coords = (doc, p, id) =>
  layerPosition(
    doc.layers.find((l) => l.id === id),
    calculateGeometry(p, doc),
  );
function samePositions(a, b, p, ids = [], amount = 0) {
  for (const l of a.layers) {
    const before = coords(a, p, l.id),
      after = coords(b, p, l.id);
    if (!l.visible || (!isGraphicSource(l.source) && !resolveLayerText(l, p).trim())) continue;
    near(after.x - before.x, ids.includes(l.id) ? amount : 0);
    near(after.y, before.y);
  }
}
for (const [id, ids, action] of [
  ["wm-003", [...maker, ...timestamp], "right"],
  ["wm-004", [...maker, ...timestamp], "center-x"],
  ["wm-009", ["gear", "lens"], "center-x"],
])
  test(id + " partial row plus other fields has one stable authoring state", () => {
    let doc = align(source(id), sony, ids, action, "photo");
    const screen = stable(doc, sony);
    for (let i = 0; i < 4; i++) {
      doc = structuredClone(edit(doc, sony));
      doc.layers.filter((l) => ids.includes(l.id)).forEach((l) => (l.opacity = 0.98 - 0.01 * i));
      samePositions(screen, stable(doc, sony), sony);
    }
  });

test("moving a composite camera group preserves all internal distances", () => {
  const d = source("wm-009"),
    ids = [...maker, "gear", "lens"];
  const after = stable(nudge(d, sony, ids), sony);
  samePositions(render(d, sony), after, sony, ids, 1);
  assert.deepEqual(layoutIssues(after, sony, measure), []);
});

test("a timestamp correction does not move the upper row with locked ISO", () => {
  const d = source("wm-003"),
    p = { ...photo, metadata: { ...photo.metadata, make: "SONY", iso: "ISO125" } };
  for (const l of d.layers) if (l.groupId === "exposure") l.locked = true;
  const after = stable(nudge(d, p, timestamp), p);
  samePositions(render(d, p), after, p, timestamp, 1);
  assert.deepEqual(layoutIssues(after, p, measure), []);
});

test("the timestamp pair reflows even after releasing its fixed range", () => {
  const d = source("wm-010");
  const screen = render(d);
  assert.ok(setDistributionRange(d, photo, timestamp, "x", null, measure));
  samePositions(screen, stable(d, photo), photo);
  d.layers.filter((l) => timestamp.includes(l.id)).forEach((l) => (l.fontSize = 60));
  const after = stable(d, photo);
  const [a, b] = measureDocumentLayers(after, photo, measure, timestamp);
  assert.ok(b.bounds.x >= a.bounds.x + a.bounds.width + 13.99);
  assert.deepEqual(layoutIssues(after, photo, measure), []);
});

test("locking equipment or releasing the entire row never changes a fitted subgroup", () => {
  const d = source("wm-006");
  assert.ok(setDistributionRange(d, longBody, exposure, "x", { reference: "canvas", ratio: 0.4 }, measure));
  const before = render(d, longBody);
  for (const l of d.layers) if (l.groupId === "equipment") l.locked = true;
  const locked = stable(d, longBody);
  samePositions(before, locked, longBody);
  assert.deepEqual(layoutIssues(locked, longBody, measure), []);
  for (const l of d.layers) delete l.locked;
  const row = d.distributions.find((r) => r.layerIds.includes("iso"));
  assert.ok(setDistributionRange(d, longBody, row.layerIds, "x", null, measure));
  const free = stable(d, longBody);
  samePositions(before, free, longBody);
  assert.deepEqual(layoutIssues(free, longBody, measure), []);
});

test("editing ISO before adding shutter preserves the semantic order of unmarked fields", () => {
  const single = { ...square, metadata: { iso: "ISO125" } };
  const next = nudge(source("curated-lab-soft"), single, ["iso"]);
  const p = { ...square, metadata: { ...single.metadata, shutter: "1/32000s" } };
  const visible = stable(next, p);
  const [a, b] = measureDocumentLayers(visible, p, measure, ["shutter", "iso"]);
  assert.ok(a.bounds.x + a.bounds.width < b.bounds.x);
  assert.deepEqual(layoutIssues(visible, p, measure), []);
});

test("two text groups cannot overwrite one another without a preflight error", () => {
  const a = align(source("wm-003"), sony, ["gear", "details"], "right", "photo");
  assert.ok(layoutIssues(stable(a, sony), sony, measure).length);
  const b = source("curated-minimal-split-rule");
  assert.ok(
    setDistributionRange(
      b,
      sony,
      b.distributions[0].layerIds,
      "x",
      { reference: "canvas", ratio: 0.955 },
      measure,
    ),
  );
  assert.ok(layoutIssues(stable(b, sony), sony, measure).length);
});

test("partial sync keeps an incomplete section and identical rule ordering", async () => {
  const { planBatch } = await import("../src/batch-plan.ts");
  const { defaultBatchSyncOptions } = await import("../src/batch-sync.ts");
  function sync(src, dst, ids, p = longBody) {
    const target = { ...p, id: "b" };
    const result = planBatch(
      {
        photos: [target],
        documents: { b: render(dst, target) },
        rawDocuments: { b: dst },
        templates: {},
        resolve: render,
      },
      {
        kind: "custom",
        source: { ...longBody, id: "a" },
        document: edit(src, longBody),
        options: {
          ...defaultBatchSyncOptions(),
          frame: false,
          regions: false,
          position: true,
          layerIds: ids,
        },
      },
    );
    return result.changes;
  }
  const d = source("wm-006");
  assert.ok(setDistributionRange(d, longBody, exposure, "x", { reference: "canvas", ratio: 0.4 }, measure));
  assert.equal(sync(d, structuredClone(d), ["iso"]).length, 0);
  const base = source("wm-003");
  assert.equal(
    sync(base, structuredClone(base), exposure, {
      ...longBody,
      metadata: { ...longBody.metadata, iso: "ISO125" },
    }).length,
    0,
  );
  const shifted = nudge(base, longBody, [...maker, ...exposure]);
  const target = structuredClone(base);
  for (const l of target.layers) if (exposure.includes(l.id)) l.locked = true;
  const [item] = sync(shifted, target, maker);
  assert.ok(item);
  samePositions(render(target, longBody), stable(item.document, longBody), longBody, maker, 1);
});

test("shift-clicking an unselected group focuses the clicked member", async () => {
  const { selectGroupedLayer } = await import("../src/layer-groups.ts");
  assert.equal(selectGroupedLayer(source("curated-lab-soft"), [], "iso", true)[0], "iso");
});

test("free pairs retain gap and anchor in sessions and template backups", async () => {
  const { prepareOfficialCatalog } = await import("../src/official-templates.ts");
  const { serializeTemplateBackup, parseTemplateBackup } = await import("../src/template-library.ts");
  const tpl = structuredClone(template("wm-010"));
  const doc = tpl.layouts.landscape;
  assert.ok(setDistributionRange(doc, photo, timestamp, "x", null, measure));
  const free = doc.distributions.find((r) => r.free).free;
  assert.equal(free.gap, 14);
  for (const saved of [
    prepareOfficialCatalog([tpl], tpl.id, "free-test", 104),
    parseTemplateBackup(serializeTemplateBackup([tpl], tpl.id)),
  ]) {
    const restored = saved.templates[0].layouts.landscape;
    assert.deepEqual(restored.distributions, doc.distributions);
    samePositions(render(doc), render(restored), photo);
  }
  for (const gap of [-1, 201, NaN, "14"]) {
    free.gap = gap;
    assert.equal(isValidEditorDocument(doc), false);
  }
});

test("output-specific circle protection and clearance don't leak into the editable layout", async () => {
  const { minimumDotDiameter } = await import("../src/export-workflow.ts");
  const doc = source("curated-editorial-zine-cover");
  const p = { ...sony, width: 1920, height: 1280 };
  doc.frame.canvasRatio = 3;
  const before = structuredClone(doc);
  for (const [quality, min] of [
    [92, 2],
    [80, 2],
    [10, 2],
    [9, 4.5],
    [1, 4.5],
  ]) {
    const dotDiameter = minimumDotDiameter({ format: "jpeg", quality });
    assert.equal(dotDiameter, min);
    const placed = resolveDocumentLayout(doc, p, measure, { width: 480, dotDiameter });
    const scale = 480 / calculateGeometry(p, placed).width;
    for (const row of placed.distributions) {
      const boxes = measureDocumentLayers(placed, p, measure, row.layerIds);
      for (const [i, { id, bounds }] of boxes.entries()) {
        const layer = placed.layers.find((l) => l.id === id);
        if (layer.shapeOptions?.kind === "dot") near(bounds.width * scale, min);
        if (i) assert.ok((bounds.x - boxes[i - 1].bounds.x - boxes[i - 1].bounds.width) * scale >= 1.249);
      }
    }
    assert.deepEqual(editableLayout(doc, placed), before);
    assert.deepEqual(doc, before);
  }
  assert.equal(minimumDotDiameter({ format: "jpeg", quality: 92, targetKb: 50, minQuality: 1 }), 4.5);
  assert.equal(minimumDotDiameter({ format: "png", quality: 1 }), 2);
});

test("aligning a cross-row selection preserves internal centers and a subsequent nudge moves only once", () => {
  for (const [id, ids] of [
    ["wm-009", ["gear", "lens"]],
    ["wm-004", [...maker, ...timestamp]],
  ]) {
    const doc = source(id);
    const before = render(doc, sony);
    const aligned = align(doc, sony, ids, "center-x", "photo");
    const after = stable(aligned, sony);
    const deltas = ids.map((key) => coords(after, sony, key).x - coords(before, sony, key).x);
    for (const delta of deltas) near(delta, deltas[0]);
    const shifted = nudge(aligned, sony, ids);
    samePositions(after, stable(shifted, sony), sony, ids, 1);
  }
});

test("external alignment translates the whole selection without flattening separately pinned cells", () => {
  const original = source("wm-009");
  const ids = [...maker, "gear", "lens"];
  const display = render(original, sony);
  const after = stable(align(original, sony, ids, "center-x", "photo"), sony);
  const delta = coords(after, sony, ids[0]).x - coords(display, sony, ids[0]).x;
  samePositions(display, after, sony, ids, delta);
});

test("align keeps relative manual offsets, span edits keep the translated midpoint", () => {
  const d = source("wm-010");
  const gap = (doc) => coords(doc, sony, "capturedTime").x - coords(doc, sony, "capturedDate").x;
  const moved = nudge(d, sony, ["capturedTime"], 20);
  const aligned = align(moved, sony, timestamp, "center-x", "photo");
  near(gap(stable(aligned, sony)), gap(render(moved, sony)));
  const shifted = nudge(d, sony, timestamp, 10);
  const mid = (doc) => {
    const [a, b] = measureDocumentLayers(render(doc, sony), sony, measure, timestamp);
    return (a.bounds.x + b.bounds.x + b.bounds.width) / 2;
  };
  const x = mid(shifted);
  assert.ok(
    setDistributionRange(shifted, sony, timestamp, "x", { reference: "canvas", ratio: 0.32 }, measure),
  );
  near(mid(shifted), x);
});

test("realigning one row does not move its former alignment partners", () => {
  const d = source("curated-film-quartz-date");
  const [equipment, readings] = d.distributions;
  const together = align(d, sony, [...equipment.layerIds, ...readings.layerIds], "center-x", "photo");
  const before = render(together, sony);
  const after = stable(align(together, sony, readings.layerIds, "center-x", "photo"), sony);
  for (const id of equipment.layerIds) near(coords(before, sony, id).x, coords(after, sony, id).x);
  assert.deepEqual(layoutIssues(after, sony, measure), []);
});

test("copying one cell to an identical document does not detach any alignment", async () => {
  const { planBatch } = await import("../src/batch-plan.ts");
  const { defaultBatchSyncOptions } = await import("../src/batch-sync.ts");
  const p = { ...sony, id: "target" };
  const failures = [];
  for (const t of templates) {
    const d = source(t.id);
    for (const r of d.distributions ?? [])
      for (const id of r.layerIds) {
        const result = planBatch(
          {
            photos: [p],
            documents: { target: render(d, p) },
            rawDocuments: { target: d },
            templates: {},
            resolve: render,
          },
          {
            kind: "custom",
            source: { ...p, id: "origin" },
            document: structuredClone(d),
            options: { ...defaultBatchSyncOptions(), position: true, layerIds: [id] },
          },
        );
        if (result.changes.length) failures.push(t.id + "/" + id);
      }
  }
  assert.deepEqual(failures, []);
});

test("syncing an aligned subgroup preserves every unselected target position including locked exposure", async () => {
  const { planBatch } = await import("../src/batch-plan.ts");
  const { defaultBatchSyncOptions } = await import("../src/batch-sync.ts");
  const p = { ...sony, id: "b" };
  for (const name of ["wm-001", "wm-003", "wm-004", "wm-006"]) {
    const d = source(name);
    const ids = name === "wm-006" ? ["camera", ...maker] : maker;
    const from = align(d, p, ids, "center-x", "photo");
    for (const l of d.layers) if (l.groupId === "exposure") l.locked = true;
    const old = render(d, p);
    const result = planBatch(
      { photos: [p], documents: { b: old }, rawDocuments: { b: d }, templates: {}, resolve: render },
      {
        kind: "custom",
        source: { ...p, id: "a" },
        document: from,
        options: { ...defaultBatchSyncOptions(), position: true, layerIds: ids },
      },
    );
    assert.equal(result.changes.length, 1);
    const after = stable(result.changes[0].document, p);
    for (const l of old.layers) {
      const expected = ids.includes(l.id) ? render(from, p) : old;
      near(coords(after, p, l.id).x, coords(expected, p, l.id).x);
      near(coords(after, p, l.id).y, coords(expected, p, l.id).y);
      assert.equal(after.layers.find((x) => x.id === l.id).locked, l.locked);
    }
  }
});

for (const [id, field] of [
  ["wm-009", "iso"],
  ["wm-009", "divider"],
  ["curated-minimal-classic-bar", "mark"],
  ["curated-dark-studio-spec", "vf"],
]) {
  test(id + " moving " + field + " and back leaves all other coordinates alone", () => {
    let current = source(id);
    const initial = stable(current, sony);
    for (let step = 1; step <= 16; step++) {
      current = nudge(current, sony, [field], step <= 8 ? 1 : -1);
      samePositions(initial, stable(current, sony), sony, [field], Math.min(step, 16 - step));
    }
  });
}

async function syncPosition(from, to, ids, addMissing = false) {
  const { planBatch } = await import("../src/batch-plan.ts");
  const { defaultBatchSyncOptions } = await import("../src/batch-sync.ts");
  const target = { ...sony, id: "target" };
  const before = structuredClone([from, to]);
  const plan = planBatch(
    {
      photos: [target],
      documents: { target: render(to, sony) },
      rawDocuments: { target: to },
      templates: {},
      resolve: render,
    },
    {
      kind: "custom",
      source: { ...sony, id: "source" },
      document: edit(from, sony),
      options: {
        ...defaultBatchSyncOptions(),
        position: true,
        frame: false,
        regions: false,
        layerIds: ids,
        addMissing,
      },
    },
  );
  assert.deepEqual([from, to], before);
  assert.equal(plan.changes.length, 1, "expected one real position change");
  return plan.changes[0].document;
}

for (const [ids, locked] of [
  [maker, timestamp],
  [timestamp, maker],
]) {
  test("sync leaves the other locked row at its displayed center when copying " + ids[0], async () => {
    const from = source("wm-003");
    const to = align(from, sony, [...maker, ...timestamp], "center-x", "photo");
    for (const l of to.layers) if (locked.includes(l.id)) l.locked = true;
    const before = stable(to, sony);
    const after = stable(await syncPosition(from, to, ids), sony);
    for (const id of locked) {
      assert.ok(after.layers.find((l) => l.id === id).locked);
      near(coords(after, sony, id).x, coords(before, sony, id).x);
      near(coords(after, sony, id).y, coords(before, sony, id).y);
    }
    assert.ok(ids.some((id) => Math.abs(coords(after, sony, id).x - coords(before, sony, id).x) > 1));
  });
}

async function withoutField(doc, id) {
  const { pruneLayoutRules } = await import("../src/document-layout.ts");
  const target = structuredClone(doc);
  target.layers = target.layers.filter((l) => l.id !== id);
  pruneLayoutRules(target);
  return target;
}

for (const id of ["wm-001", "wm-003", "wm-004", "wm-006"]) {
  test(id + " adding missing ISO with its complete group restores row membership", async () => {
    const from = source(id);
    const target = await withoutField(from, "iso");
    const result = await syncPosition(from, target, exposure, true);
    assert.equal(result.layers.find((l) => l.id === "iso").groupId, "exposure");
    assert.deepEqual(result.distributions, from.distributions);
    const page = stable(result, sony);
    samePositions(stable(from, sony), page, sony);
    assert.deepEqual(layoutIssues(page, sony, measure), []);
  });
}

test("partial sync copies a correction by member even when another slot was deleted", async () => {
  const from = source("wm-001");
  const target = await withoutField(from, "focalLength");
  const next = await syncPosition(nudge(from, sony, ["iso"], 10), target, ["iso"]);
  samePositions(stable(target, sony), stable(next, sony), sony, ["iso"], 10);
});

test("the output pixel floor applies to text without a distribution or a dot", () => {
  const d = source("wm-010");
  delete d.distributions;
  delete d.alignments;
  d.layers = [0.39, 0.61].map((x, i) => ({
    ...d.layers[2],
    id: "caption" + i,
    source: "custom",
    region: "canvas",
    customValue: "W".repeat(32),
    x,
    y: 0.5,
    fontSize: 8,
    groupId: "pair",
    textOptions: undefined,
  }));
  const small = resolveDocumentLayout(d, sony, measure, { width: 64 });
  assert.ok(layoutIssues(small, sony, measure, { width: 64 }).some((i) => i.message.includes("重叠")));
  assert.equal(d.layers[0].fontSize, 8);
});

test("ordinary lines in separate groups participate in the collision check", () => {
  const d = source("wm-001");
  const line = d.layers.find((l) => l.source === "shape");
  delete d.distributions;
  delete d.alignments;
  d.layers = [0, 1, 2, 3].map((i) => ({
    ...line,
    id: "bar" + i,
    groupId: i < 2 ? "a" : "b",
    region: "canvas",
    x: i === 3 ? 0.75 : 0.5,
    y: i === 1 ? 0.25 : 0.5,
    shapeOptions: { kind: "line", width: i < 2 ? 240 : 2, height: i < 2 ? 2 : 240 },
  }));
  assert.ok(layoutIssues(d, sony, measure).some((i) => i.message.includes("重叠")));
});

test("batch restore of each deleted member rebuilds complete groups across both orientations", async () => {
  const { pruneLayerGroups } = await import("../src/layer-groups.ts");
  const { synchronizeDocument, defaultBatchSyncOptions } = await import("../src/batch-sync.ts");
  const failures = [];
  let count = 0;
  for (const t of templates) {
    for (const [orientation, doc] of Object.entries(t.layouts)) {
      const p = orientation === "portrait" ? { ...sony, width: 1000, height: 1500 } : sony;
      const before = render(doc, p);
      for (const l of doc.layers.filter((l) => l.groupId)) {
        const target = await withoutField(doc, l.id);
        pruneLayerGroups(target);
        const ids = doc.layers.filter((other) => other.groupId === l.groupId).map((other) => other.id);
        const { document: restored } = synchronizeDocument(
          doc,
          target,
          {
            ...defaultBatchSyncOptions(),
            frame: false,
            regions: false,
            position: true,
            addMissing: true,
            layerIds: ids,
          },
          {},
          {},
          render(target, p),
          { photo: p, resolve: render },
        );
        const after = stable(restored, p);
        const same = before.layers.every((original) => {
          const result = after.layers.find((r) => r.id === original.id);
          return (
            result?.groupId === original.groupId &&
            result?.visible === original.visible &&
            Math.hypot(result.x - original.x, result.y - original.y) < 0.000001
          );
        });
        if (!same) failures.push(t.id + "/" + orientation + "/" + l.id);
        count++;
      }
    }
  }
  assert.ok(count >= 475);
  assert.deepEqual(failures, []);
});

test("range edits leave former cross-group partners at their displayed positions", () => {
  for (const id of ["wm-009", "wm-003"]) {
    const original = source(id);
    const members = original.layers
      .filter((l) => l.groupId === (id === "wm-009" ? "equipment" : "maker"))
      .map((l) => l.id);
    const d = align(original, sony, [...members, ...exposure], "center-x", "photo");
    for (const l of d.layers) if (members.includes(l.id)) l.locked = true;
    const before = stable(d, sony);
    for (const ratio of [0.28, 0.32, 0.28]) {
      assert.ok(setDistributionRange(d, sony, exposure, "x", { reference: "canvas", ratio }, measure));
      const after = stable(d, sony);
      for (const member of members) {
        near(coords(after, sony, member).x, coords(before, sony, member).x);
        near(coords(after, sony, member).y, coords(before, sony, member).y);
      }
    }
  }
});

for (const [id, partner, moved] of [
  ["wm-009", "divider", "bar"],
  ["curated-minimal-split-rule", "focal", "hairline"],
]) {
  test(id + " moving one member after selection alignment keeps the other row in place", () => {
    const d = align(source(id), sony, [partner, moved], "left", "selection");
    const before = stable(d, sony);
    const after = nudge(d, sony, [moved]);
    samePositions(before, stable(after, sony), sony, [moved], 1);
    samePositions(before, stable(nudge(after, sony, [moved], -1), sony), sony);
  });
}

for (const id of ["wm-001", "wm-003", "wm-004", "wm-006"]) {
  test(id + " selective repair restores ISO without adding a missing brand", async () => {
    const { pruneLayerGroups } = await import("../src/layer-groups.ts");
    const from = source(id);
    const expected = await withoutField(from, "brand");
    pruneLayerGroups(expected);
    const partial = await withoutField(expected, "iso");
    const result = await syncPosition(from, partial, exposure, true);
    assert.ok(!result.layers.some((l) => l.id === "brand"));
    assert.deepEqual(result.distributions, expected.distributions);
    assert.deepEqual(result.alignments, expected.alignments);
    samePositions(stable(expected, sony), stable(result, sony), sony);
  });
}

for (const [id, badge, line] of [
  ["curated-dark-studio-spec", "vf", "vdiv"],
  ["curated-minimal-classic-bar", "mark", "divider"],
]) {
  test(id + " syncing a badge preserves the locked line in a free distribution", async () => {
    const from = source(id),
      to = source(id);
    to.layers.find((l) => l.id === line).locked = true;
    const next = await syncPosition(nudge(from, sony, [badge]), to, [badge]);
    samePositions(stable(to, sony), stable(next, sony), sony, [badge], 1);
  });
}

test("default lines and painted vector strokes count at their rendered dimensions", () => {
  const d = source("wm-001");
  const bar = d.layers.find((l) => l.source === "shape");
  delete d.alignments;
  delete d.distributions;
  d.layers = [0, 1, 2, 3].map((i) => ({
    ...bar,
    id: "line" + i,
    region: "canvas",
    groupId: i < 2 ? "one" : "two",
    x: i === 3 ? 0.9 : 0.5,
    y: i === 1 ? 0.2 : 0.5,
    rotation: i === 2 ? 90 : 0,
    shapeOptions: undefined,
  }));
  assert.ok(isValidEditorDocument(d));
  assert.ok(layoutIssues(d, sony, measure).length, "default orthogonal lines");
  const g = calculateGeometry(sony, d);
  Object.assign(d.layers[0], {
    source: "vectorMark",
    markOptions: {
      width: 200,
      height: 200,
      primitives: [{ type: "line", x1: 100, x2: 100, y1: 0, y2: 100, strokeWidth: 20 }],
    },
  });
  Object.assign(d.layers[2], {
    rotation: 0,
    x: 0.5 + 110 / g.width,
    shapeOptions: { kind: "dot", width: 8, height: 8 },
  });
  assert.ok(isValidEditorDocument(d));
  assert.ok(layoutIssues(d, sony, measure).length, "stroke ink reaches beyond the nominal width");
});
