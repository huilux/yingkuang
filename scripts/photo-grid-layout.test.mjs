import test from "node:test";
import assert from "node:assert/strict";
import { layoutPhotoGrid, gridViewport, gridStep } from "../src/photo-grid-layout.ts";
const photos = Array.from({ length: 2000 }, (_, i) => ({
  width: [1920, 853, 880, 2200, 10000, 120][i % 6],
  height: [1280, 1280, 880, 900, 580, 3400][i % 6],
}));

test("photo grid preserves sequence, bounds and every item across supported widths", () => {
  for (const width of [400, 720, 1020, 1440, 1920])
    for (const target of [110, 205, 310]) {
      const layout = layoutPhotoGrid(photos, width, target, 26);
      let count = 0;
      for (const [i, row] of layout.rows.entries()) {
        assert.equal(row.first, count);
        let end = 0;
        for (const cell of row.cells) {
          assert.ok(cell.width > 0 && cell.x >= end && cell.x + cell.width <= width);
          assert.equal(layout.rowOf[count++], i);
          end = cell.x + cell.width;
        }
        assert.ok(row.y + row.height + 26 <= layout.height);
      }
      assert.equal(count, photos.length);
      const last = gridViewport(layout.rows, layout.height - 640, 640);
      assert.equal(last.end, layout.rows.length);
      assert.ok(last.end - last.start < 15);
    }
});

test("grid navigation stays near the previous column, including a sparse last row", () => {
  const grid = layoutPhotoGrid(Array(7).fill({ width: 1, height: 1 }), 620, 200, 25);
  assert.deepEqual(
    grid.rows.map((row) => row.cells.length),
    [3, 3, 1],
  );
  assert.equal(gridStep(grid, 1, "ArrowDown"), 4);
  assert.equal(gridStep(grid, 5, "ArrowDown"), 6);
  assert.equal(gridStep(grid, 6, "ArrowUp"), 3);
  assert.equal(gridStep(grid, 0, "ArrowLeft"), 0);
  assert.equal(gridStep(grid, -1, "End"), 6);
  assert.equal(gridStep(layoutPhotoGrid([], 512, 150, 22), -1, "Home"), -1);
});
