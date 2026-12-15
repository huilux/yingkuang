import test from "node:test";
import assert from "node:assert/strict";
import { photoListWindow, photoCardWidth, filmstripCardWidth, filmstripTarget } from "../src/photo-list-window.ts";

test("horizontal photo windows stay bounded for thousands of cards and retain overscan at either end", () => {
  assert.deepEqual(photoListWindow(10000, 0, 10 * photoCardWidth), { start: 0, end: 14 });
  assert.deepEqual(photoListWindow(10000, 500 * photoCardWidth, 10 * photoCardWidth), {
    start: 496,
    end: 514,
  });
  assert.deepEqual(photoListWindow(10000, 9995 * photoCardWidth, 10 * photoCardWidth), {
    start: 9991,
    end: 10000,
  });
  assert.deepEqual(photoListWindow(0, 0, 0), { start: 0, end: 0 });
  assert.deepEqual(photoListWindow(2, -100, 10 * photoCardWidth), { start: 0, end: 2 });
});

test("keyboard paging and virtual slots share caption-aware filmstrip widths", () => {
  assert.equal(filmstripCardWidth(110, 1), photoCardWidth);
  assert.equal(filmstripCardWidth(103, 1.15), 131);
  assert.equal(filmstripCardWidth(103, 1.3), 146);
  assert.equal(filmstripCardWidth(64, 1.3), 80);
  assert.equal(filmstripCardWidth(122, 1), 128);
  const wide = filmstripCardWidth(191, 1);
  assert.ok(wide > 230);
  for (const w of [wide, 146, 80]) {
    assert.deepEqual(photoListWindow(10000, 500 * w, 5 * w, w), { start: 496, end: 509 });
    assert.deepEqual(photoListWindow(10000, 9998 * w, 2 * w, w), { start: 9994, end: 10000 });
  }
});

test("current photo locator uses the rendered card width and detects partially clipped edges", () => {
  const width = 500;
  for (const w of [80, 116, 146, 231]) {
    const start = 6 + 124 * w;
    const center = start + (w - width) / 2;
    assert.deepEqual(filmstripTarget(124, w, 6, width, start + 1), {side: "left", center});
    assert.deepEqual(filmstripTarget(124, w, 6, width, start + w - width - 1), {side: "right", center});
    assert.deepEqual(filmstripTarget(124, w, 6, width, center), {side: "visible", center});
    assert.equal(filmstripTarget(0, w, 6, width, 800).center, 0);
  }
});
