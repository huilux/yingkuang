import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { markSize, markTint, resolveBrand, suggestMark } from "../src/brand-marks.ts";
import { builtInTemplates, isValidEditorDocument } from "../src/builtin-template-catalog.ts";
import { nextLayer, resolveLayerText } from "../src/editor-model.ts";
import { serializeSingleTemplateExport } from "../src/template-library.ts";
import { prepareOfficialCatalog } from "../src/official-templates.ts";
import { resolveDocumentLayout, editableLayout } from "../src/document-layout.ts";
import { fontGlyphCoverage } from "../src/font-glyphs.ts";

const mark = nextLayer("brandMark", 0);
const png = { ...suggestMark("NIKON.png"), dataUrl: "data:image/png;base64,TEST", id: "personal" };
const vector = {
  ...suggestMark("other.svg"),
  match: "NIKON,alternate",
  dataUrl: "data:image/svg+xml;base64,TEST",
  id: "vector",
};
const color = { ...suggestMark("Nikon-color.png"), dataUrl: "data:image/png;base64,COLOR", id: "color" };
const photo = {
  metadata: { make: "NIKON CORPORATION", model: "Z 8" },
  profile: { marks: [png, vector, color] },
  width: 1500,
  height: 1000,
};
const watermarks = builtInTemplates().filter((t) => t.tags?.includes("摄影水印"));
const layout = (id) => watermarks.find((t) => t.id === id).layouts.landscape;
test("photography templates are built in and the four exposure fields stay independently editable", () => {
  for (let number = 1; number <= 10; number++) {
    const id = "wm-" + String(number).padStart(3, "0");
    const item = watermarks.find((t) => t.id === id);
    assert.ok(item?.builtIn, id);
    if (id === "wm-010") continue; // Model and timestamp only.
    for (const doc of [item.layouts.landscape, item.layouts.portrait]) {
      for (const source of ["focalLength", "aperture", "shutter", "iso"]) {
        assert.ok(
          doc.layers.some((layer) => layer.source === source),
          id + " " + source,
        );
      }
    }
  }
});
test("brand rules follow the saved binding and version, not the original filename or text layers", () => {
  assert.equal(resolveLayerText(mark, photo), vector.dataUrl);
  assert.equal(resolveLayerText(nextLayer("make", 0), photo), "NIKON CORPORATION");
  assert.equal(resolveLayerText(nextLayer("model", 0), photo), "Z 8");
  assert.equal(resolveBrand({ ...mark, brandOptions: { variant: "color" } }, photo), color.dataUrl);
  assert.equal(resolveBrand({ ...mark, brandOptions: { mode: "text" } }, photo), "NIKON");
  assert.equal(
    resolveBrand({ ...mark, brandOptions: { mode: "image" } }, { ...photo, profile: undefined }),
    "",
  );
  assert.equal(
    resolveBrand(mark, { ...photo, profile: { marks: [vector, { ...png, preferred: true }] } }),
    png.dataUrl,
  );
  assert.equal(resolveBrand(mark, { ...photo, overrides: { make: "alternate" } }), vector.dataUrl);
  assert.equal(resolveBrand(mark, { metadata: { make: "Panasonic", model: "DC-S9" } }), "LUMIX");
  assert.equal(resolveBrand({ ...mark, brandOptions: { field: "lens" } }, photo), "");
  assert.equal(
    resolveBrand(
      { ...mark, brandOptions: { field: "lens" } },
      { ...photo, metadata: { "exif:LensMake": "Nikon" } },
    ),
    vector.dataUrl,
  );
});
test("image sizing preserves aspect ratio and corners use the requested colors", () => {
  assert.deepEqual(markSize({ maxHeight: 5, width: 20 }, { width: 4, height: 2 }), {
    width: 100,
    height: 50,
  });
  assert.deepEqual(markSize({ round: true, width: 10 }, { width: 4, height: 2 }), {
    width: 100,
    height: 100,
  });
  assert.equal(markTint(mark, { type: "solid", color: "#FFFFFF" }), undefined);
  assert.equal(
    markTint({ ...mark, brandOptions: { ink: "auto" } }, { type: "solid", color: "#FFFFFF" }),
    "#161616",
  );
  assert.equal(
    markTint({ ...mark, brandOptions: { ink: "auto" } }, { type: "solid", color: "#000000" }),
    "#ffffff",
  );
});
test("artwork is never a string variable or a template payload", () => {
  const pattern = { ...nextLayer("custom", 0), customValue: "{brandMark}", textOptions: { variables: true } };
  assert.equal(resolveLayerText(pattern, photo), "");
  const doc = layout("wm-001");
  for (const patch of [
    { customValue: png.dataUrl },
    { brandOptions: { image: vector.dataUrl } },
    { brandOptions: { width: 0 } },
    { brandOptions: { field: "url" } },
  ]) {
    const changed = structuredClone(doc);
    Object.assign(
      changed.layers.find((l) => l.source === "brandMark"),
      patch,
    );
    assert.equal(isValidEditorDocument(changed), false);
  }
  for (const template of watermarks) {
    const data = serializeSingleTemplateExport(template);
    assert(!/data:image|\/home\/|file:\/\//.test(data));
    assert.equal(template.cover, "/demo.jpg");
    for (const doc of Object.values(template.layouts)) {
      assert.ok(isValidEditorDocument(doc));
      assert.ok(doc.layers.filter((l) => l.id === "location").every((l) => !l.visible));
    }
  }
  const catalog = prepareOfficialCatalog(watermarks, "wm-001", "test", 1);
  assert.deepEqual(
    catalog.templates.map((t) => t.layouts),
    watermarks.map((t) => t.layouts),
  );
});
test("missing images drop adjacent separators only in the resolved layout", () => {
  const doc = structuredClone(layout("wm-001"));
  doc.layers.find((l) => l.source === "brandMark").brandOptions.mode = "image";
  const measure = () => ({ width: 45, height: 10 });
  const hidden = resolveDocumentLayout(doc, { ...photo, metadata: { iso: "ISO100" } }, measure);
  assert.equal(hidden.layers.find((l) => l.id === "divider").visible, false);
  assert.equal(editableLayout(doc, hidden).layers.find((l) => l.id === "divider").visible, true);
  const again = resolveDocumentLayout(hidden, { ...photo, metadata: { iso: "ISO100" } }, measure);
  for (const id of ["brand", "divider"]) {
    assert.equal(hidden.layers.find((l) => l.id === id).x, again.layers.find((l) => l.id === id).x);
  }
  const wide = layout("wm-009");
  assert.equal(
    resolveDocumentLayout(wide, { ...photo, width: 2500 }, measure).layers[0].shapeOptions.width,
    2500,
  );
});
test("device labels use Greek and Chinese glyphs from the pinned font sources", () => {
  const fonts = JSON.parse(readFileSync(new URL("../src/font-catalog.json", import.meta.url), "utf8"));
  for (const [family, sample] of [
    ["Inter", "α7S II 1/60s"],
    ["JetBrains Mono", "α7S II 1/60s"],
    ["Noto Sans SC", "曝光补偿摄影师"],
  ]) {
    const file = fonts.find((font) => font.family === family).files[0].path;
    const bytes = readFileSync(new URL("../public/fonts/" + file, import.meta.url));
    const has = fontGlyphCoverage(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
    for (const c of sample) assert(has(c), family + " missing " + c);
  }
});

test("exposure readings and linked labels move together and allow individual edits", async () => {
  const { groupMembers, selectedGroup } = await import("../src/layer-groups.ts");
  for (const t of watermarks)
    for (const doc of Object.values(t.layouts)) {
      const groups = [];
      if (t.id !== "wm-010") groups.push(["focalLength", "aperture", "shutter", "iso"]);
      if (doc.layers.some((layer) => layer.id === "capturedDate"))
        groups.push(["capturedDate", "capturedTime"]);
      if (t.id === "wm-005") groups.push(["title", "date"]);
      if (t.id === "wm-006") groups.push(["portrait", "author"]);
      if (t.id === "wm-009") groups.push(["brand", "divider", "gear", "lens"]);
      for (const members of groups) {
        const id = selectedGroup(doc, members);
        assert.ok(id, t.id + " group " + members);
        for (const member of members) {
          assert.deepEqual(groupMembers(doc, member), members);
          assert.deepEqual(groupMembers(doc, member, id), [member]);
        }
      }
      for (const layer of doc.layers.filter((l) => l.source.startsWith("exif:GPS")))
        assert.equal(layer.visible, false);
    }
});

test("fitted rows keep authored sizes on save and their actual sizes on a manual drag", async () => {
  const { releaseLayoutRules } = await import("../src/document-layout.ts");
  const { calculateGeometry } = await import("../src/editor-model.ts");
  const { groupMembers } = await import("../src/layer-groups.ts");
  const { moveSelection } = await import("../src/selection-model.ts");
  const { sameLayoutValue } = await import("../src/template-layout.ts");
  const base = layout("wm-003");
  const sample = {
    width: 1000,
    height: 1000,
    metadata: {
      make: "HASSELBLAD",
      model: "X2D 100C Earth Explorer",
      iso: "ISO12800",
      shutter: "1/8000s",
      aperture: "f/16",
      focalLength: "1200mm",
      capturedAt: "2026:08:15 10:22:00",
    },
  };
  const measure = (l, s) =>
    l.source === "shape" ? l.shapeOptions : { width: s.length * l.fontSize * 0.56, height: l.fontSize };
  const drawn = resolveDocumentLayout(base, sample, measure);
  const ids = groupMembers(drawn, "iso");
  const group = drawn.layers.filter((l) => ids.includes(l.id));
  assert.equal(new Set(group.map((l) => l.fontSize)).size, 1);
  assert.ok(group[0].fontSize < base.layers.find((l) => l.id === "iso").fontSize);
  const editable = structuredClone(editableLayout(base, drawn));
  assert.deepEqual(
    editable.layers.map((l) => l.fontSize),
    base.layers.map((l) => l.fontSize),
  );
  assert.ok(sameLayoutValue(resolveDocumentLayout(editable, sample, measure), drawn));
  const geo = calculateGeometry(sample, drawn);
  const move = moveSelection(group, geo, { x: -5, y: 0 });
  releaseLayoutRules(editable, move, geo, drawn);
  for (const { id, patch } of move)
    Object.assign(
      editable.layers.find((l) => l.id === id),
      patch,
    );
  const moved = resolveDocumentLayout(editable, sample, measure);
  for (const layer of group) {
    const current = moved.layers.find((l) => l.id === layer.id);
    assert.equal(current.fontSize, layer.fontSize);
    assert.ok(Math.abs((current.x - layer.x) * geo.width + 5) < 0.001);
  }
});

test("EV and device names are not repeated, and the date caption preserves ordinal suffixes", () => {
  const ev = layout("wm-009").layers.find((l) => l.id === "ev");
  for (const raw of ["-1.33", "-1.33EV", "-1.33 EV", "EV -1.33"]) {
    assert.equal(resolveLayerText(ev, { metadata: { exposureBias: raw } }), "曝光补偿: -1.33 EV");
  }
  assert.equal(resolveLayerText(ev, { metadata: {} }), "");
  const phone = layout("wm-002").layers.find((l) => l.id === "camera");
  assert.equal(
    resolveLayerText(phone, { metadata: { make: "HUAWEI", model: "Huawei Pura90 Pro Max" } }),
    "Pura90 Pro Max",
  );
  const date = layout("wm-005").layers.find((l) => l.id === "date");
  for (const [day, expected] of [
    ["01", "1st"],
    ["11", "11th"],
    ["12", "12th"],
    ["13", "13th"],
    ["14", "14th"],
    ["22", "22nd"],
    ["23", "23rd"],
  ]) {
    assert.ok(
      resolveLayerText(date, { metadata: { capturedAt: "2026:05:" + day } }).includes(
        "MAY " + expected + ", 2026",
      ),
    );
  }
});
