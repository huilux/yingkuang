import test from "node:test";
import assert from "node:assert/strict";
import { filmstripOffsets, filmstripTarget, numberedSeries, photoListWindow } from "../src/photo-list-window.ts";

const mixed = [
  { width: 6000, height: 4000 },
  { width: 4000, height: 6000 },
  { width: 2700, height: 2700 },
  { width: 8400, height: 3200 },
];

test("portraits, landscapes and wide photos share a height and a gap", () => {
  for (const [height, photoHeight, scale, gap] of [
    [63, 40, 1, 10],
    [103, 54, 1.3, 24],
    [122, 73, 1, 12],
    [191, 142, 1.15, 12],
  ]) {
    const edges = filmstripOffsets(mixed, height, 900, scale);
    assert.equal(edges[0], 0);
    mixed.forEach((photo, i) => {
      const expected = Math.round(photoHeight * photo.width / photo.height) + gap;
      assert.equal(edges[i + 1] - edges[i], expected);
    });
  }
});

test("extreme dimensions leave a check target and fit inside the viewport", () => {
  const scans = [{width: 1, height: 8000}, {width: 8000, height: 1}];
  for (const height of [63, 74, 122, 191]) {
    const [first, middle, end] = filmstripOffsets(scans, height, 380, 1.3);
    assert.ok(middle - first >= 24);
    assert.ok(end - middle <= 380 - 12);
  }
});

test("virtual windows track variable-width slots with four extra photos at each end", () => {
  const photos = Array.from({length: 10000}, (_, i) => mixed[i % mixed.length]);
  for (const height of [63, 103, 122, 191]) {
    const edges = filmstripOffsets(photos, height, 900, 1);
    for (const i of [0, 500, 501, 502, 503, 9995]) {
      const width = edges[i + 5] - edges[i];
      const start = Math.max(0, i - 4);
      assert.deepEqual(photoListWindow(edges, edges[i], width), {
        start, end: Math.min(10000, i + 9),
      });
      // The right edge may cross a new item before the first one scrolls out.
      assert.deepEqual(photoListWindow(edges, edges[i] + 1, width), {
        start, end: Math.min(10000, i + 10),
      });
    }
  }
  assert.deepEqual(photoListWindow([0], 0, 0), {start: 0, end: 0});
  assert.deepEqual(photoListWindow([0, 40, 120], -100, 400), {start: 0, end: 2});
});

test("locator and keyboard reveal use each photo's own center and both edges", () => {
  const edges = filmstripOffsets([...mixed, ...mixed, ...mixed], 122, 500, 1);
  for (const i of [4, 5, 6, 7]) {
    const left = 6 + edges[i], right = 6 + edges[i + 1];
    const center = (left + right - 500) / 2;
    assert.deepEqual(filmstripTarget(edges, i, 6, 500, left + 1), {side: "left", center, reveal: edges[i]});
    assert.deepEqual(filmstripTarget(edges, i, 6, 500, right - 501), {side: "right", center, reveal: right - 500});
    assert.deepEqual(filmstripTarget(edges, i, 6, 500, center), {side: "visible", center, reveal: center});
  }
  assert.equal(filmstripTarget(edges, 0, 6, 500, 800).center, 0);
});

test("shot numbers are only an unambiguous shortcut within one series", () => {
  const series = (...names) => numberedSeries(names.map(fileName => ({ fileName })));
  assert.ok(series("PANA0709.JPG", "PANA0710.JPG", "PANA0711.JPG"));
  assert.ok(!series("PANA0709.JPG"));
  assert.ok(!series("PANA0709.JPG", "DSC0709.JPG"));
  assert.ok(!series("PANA0709.JPG", "PANA0710.png"));
  assert.ok(!series("PANA0709.JPG", "PANA0709.JPG"));
  assert.ok(!series("sunrise.jpg", "sunset.jpg"));
});
