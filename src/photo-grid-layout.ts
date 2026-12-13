import type { PhotoAsset } from "./types";

export type GridRow = {
  y: number;
  height: number;
  first: number;
  cells: { x: number; width: number }[];
};
export type GridLayout = { rows: GridRow[]; rowOf: number[]; height: number };

// Justify a run of photos against its neighbours. Only the last row may run
// short. A very wide panorama or very tall scan is letterboxed, never cropped.
export function layoutPhotoGrid(
  photos: readonly Pick<PhotoAsset, "width" | "height">[],
  width: number,
  target: number,
  caption: number,
  gap = 6,
): GridLayout {
  const rows: GridRow[] = [];
  const rowOf: number[] = [];
  let y = 0;
  if (width < 1) return { rows, rowOf, height: 0 };
  const ratios = photos.map((photo) => Math.max(0.45, Math.min(3.2, photo.width / (photo.height || 1))));
  for (let first = 0; first < ratios.length; ) {
    let end = first + 1;
    let sum = ratios[first];
    let available = width;
    while (end < ratios.length && available / sum > target) {
      const next = (available - gap) / (sum + ratios[end]);
      if (next < target && target - next > available / sum - target) break;
      sum += ratios[end++];
      available -= gap;
    }
    const fitted = available / sum;
    const h = Math.min(target * (end === ratios.length ? 1.08 : 1.4), fitted);
    const height = Math.max(1, Math.round(h));
    const cells: GridRow["cells"] = [];
    let offset = 0;
    for (let index = first; index < end; index++) {
      const x = Math.round(offset);
      offset += ratios[index] * h;
      cells.push({ x, width: Math.max(1, Math.round(offset) - x) });
      rowOf.push(rows.length);
      offset += gap;
    }
    rows.push({ y, height, first, cells });
    y += height + caption + gap;
    first = end;
  }
  return { rows, rowOf, height: Math.max(0, y - gap) };
}

export function gridViewport(rows: readonly GridRow[], top: number, height: number) {
  function lowerBound(y: number) {
    let lo = 0,
      hi = rows.length;
    while (lo < hi) {
      const mid = (hi + lo) >> 1;
      if (rows[mid].y < y) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  return {
    start: Math.max(0, lowerBound(top) - 2),
    end: Math.min(rows.length, lowerBound(top + height) + 1),
  };
}

export function gridStep(layout: GridLayout, current: number, key: string) {
  const count = layout.rowOf.length;
  if (!count) return -1;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (current < 0 || current >= count) return 0;
  if (key === "ArrowLeft") return Math.max(current - 1, 0);
  if (key === "ArrowRight") return Math.min(current + 1, count - 1);
  const rowIndex = layout.rowOf[current];
  const row = layout.rows[rowIndex];
  const next = layout.rows[rowIndex + (key === "ArrowUp" ? -1 : 1)];
  if (!next) return current;
  const item = row.cells[current - row.first];
  const center = item.x + item.width / 2;
  const distance = (i: number) => Math.abs(next.cells[i].x + next.cells[i].width / 2 - center);
  return next.first + next.cells.reduce((best, _, i) => (distance(i) < distance(best) ? i : best), 0);
}
