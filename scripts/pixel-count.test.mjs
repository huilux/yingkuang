import assert from "node:assert/strict";
import test from "node:test";
import { pixelTotal, pixelCount, pixelDetail, pixelLabel } from "../src/pixels.ts";
import { createDefaultDocument, metadataValue } from "../src/editor-model.ts";
import { cropPixels } from "../src/photo-crop.ts";
import { makeDeliveryProof } from "../src/delivery-proof.ts";
import { formatPresets } from "../src/contact-sheet.ts";

test("photographic pixel totals keep exact counts and round the short labels predictably", () => {
  for (const [width, height, short, exact] of [
    [6000, 4000, "2400 万像素", "24,000,000 像素"],
    [3000, 2402, "720.6 万像素", "7,206,000 像素"],
    [1500, 1173, "176 万像素", "1,759,500 像素"],
    [1920, 1080, "207.4 万像素", "2,073,600 像素"],
    [320, 400, "12.8 万像素", "128,000 像素"],
    [64, 64, "4,096 像素", "4,096 像素"],
    [1, 1, "1 像素", "1 像素"],
    [16000, 16000, "2.56 亿像素", "256,000,000 像素"],
  ]) {
    const size = { width, height };
    assert.equal(pixelTotal(size), width * height);
    assert.equal(pixelCount(size), short);
    assert.equal(pixelCount(size, true), exact);
    assert.equal(pixelLabel(size), `${width} × ${height} px · ${short}`);
    assert.ok(pixelDetail(size).includes(exact));
    assert.equal(pixelCount({ width: height, height: width }), short);
  }
  for (const [, width, height] of formatPresets)
    assert.ok(pixelDetail({ width, height }).includes((width * height).toLocaleString("zh-CN")));
  for (const width of [NaN, Infinity, 0, -2, 1.5, 1e22]) {
    assert.equal(pixelTotal({ width, height: 4 }), undefined);
    assert.equal(pixelLabel({ width, height: 4 }), "尺寸待确认");
  }
});
test("crop, original, and proof use independent dimensions and leave printed metadata alone", () => {
  const source = {
    id: "a",
    path: "/test/a.jpg",
    fileName: "a.jpg",
    width: 6000,
    height: 4000,
    megapixels: 1,
    metadata: {},
    crop: { x: 0, y: 0, width: 0.5, height: 0.5, rotation: 90 },
  };
  const doc = createDefaultDocument();
  assert.equal(pixelTotal(cropPixels(source)), 6000000);
  assert.equal(metadataValue(source, "dimensions"), "6000 × 4000");
  const job = {
    name: "feed",
    request: {
      settings: { format: "jpeg", size: "exact", width: 1080, height: 1350 },
      items: [{ path: source.path, document: doc, crop: source.crop }],
    },
  };
  const copy = JSON.stringify(job);
  const proof = makeDeliveryProof(job, [source]);
  assert.equal(pixelDetail(proof.output), "1080 × 1350 px · 145.8 万像素（1,458,000 像素）");
  assert.equal(proof.dimensions, "1080 × 1350");
  assert.equal(JSON.stringify(job), copy);
});
