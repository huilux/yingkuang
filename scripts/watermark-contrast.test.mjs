import test from "node:test";
import assert from "node:assert/strict";
import { createDefaultDocument } from "../src/editor-model.ts";
import { suggestWatermarkInk } from "../src/watermark-contrast.ts";

const photo = { width: 1500, height: 1000, metadata: {} };
const measure = () => ({ width: 110, height: 20 });
function frame(layers, color = "#202020") {
  const model = createDefaultDocument();
  model.frame = {
    type: "solid",
    paddingX: 5,
    paddingY: 5,
    color,
    blur: 0,
    radius: 0,
    brightness: 100,
    shadow: 0,
  };
  for (const region of Object.values(model.regions)) region.enabled = false;
  model.regions.bottom = { enabled: true, extra: 3, safePadding: 0 };
  model.layers = layers.map((patch, i) => ({
    ...model.layers[0],
    source: "custom",
    customValue: "Example",
    region: "bottom",
    x: 0.5,
    y: 0.5,
    color: "#232323",
    visible: true,
    opacity: 1,
    rotation: 0,
    id: String(i),
    ...patch,
  }));
  return model;
}

test("readability only offers an explicit ink choice on solid margins, without mutating the template", () => {
  const dark = frame([{}, { color: "#fefefe" }, { opacity: 0.8 }]);
  const before = structuredClone(dark);
  assert.deepEqual(suggestWatermarkInk(dark, photo, measure), {
    color: "#FFFFFF",
    label: "白色",
    targets: ["0", "2"],
  });
  assert.deepEqual(dark, before);
  const bright = frame([{ color: "#EEE" }, { color: "#161616" }], "#fff");
  assert.deepEqual(suggestWatermarkInk(bright, photo, measure)?.targets, ["0"]);
  assert.equal(suggestWatermarkInk(bright, photo, measure)?.color, "#161616");
  bright.frame.type = "blur";
  assert.equal(
    suggestWatermarkInk(bright, photo, () => assert.fail("Never measure a blurred border")),
    undefined,
  );
});

test("locks, opacity, hidden fields, signatures and absent EXIF are respected", () => {
  const model = frame([
    { locked: true, groupId: "pair" },
    { groupId: "pair" },
    { visible: false },
    { opacity: 0 },
    { opacity: 0.03 },
    { source: "signatureImage" },
    { region: "canvas" },
    { region: "left" },
    { customValue: "" },
    { source: "focalLength" },
    { color: "not-a-color" },
  ]);
  assert.equal(suggestWatermarkInk(model, photo, measure), undefined);
  assert.deepEqual(
    suggestWatermarkInk(model, { ...photo, metadata: { focalLength: "50mm" } }, measure)?.targets,
    ["9"],
  );
});

test("measured text must fit on the actual border after rotation, trim and shadow", () => {
  const model = frame([{ rotation: 90 }, { y: 0.02 }, { x: 0.01 }, { y: 0.99 }, {}]);
  assert.deepEqual(suggestWatermarkInk(model, photo, measure)?.targets, ["4"]);
  model.frame.shadow = 30;
  assert.equal(suggestWatermarkInk(model, photo, measure), undefined);
  model.frame.shadow = 0;
  model.regions.bottom.enabled = false;
  assert.equal(suggestWatermarkInk(model, photo, measure), undefined);
});
