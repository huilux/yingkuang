import { cropPixels } from "../photo-crop.ts";
import { calculateGeometry } from "../editor-model.ts";
import type { EditorDocument, PhotoAsset } from "../types";
import type { ContactSheetLayout } from "../contact-sheet";
import { captionHeight, cellSizeIssue, type Cell, type SourceLayout } from "./geometry.ts";

type Size = { width: number; height: number };
type Box = Pick<Cell, "width" | "height" | "left" | "top">;
export type SheetPlan = {
  layout: ContactSheetLayout;
  boxes?: Box[];
  original?: Size;
  issue?: string;
};
const longest = 30_000,
  area = 256_000_000;

export function printSize(photo: PhotoAsset, doc?: EditorDocument): Size {
  const { width, height } = cropPixels(photo);
  if (!doc) return { width, height };
  const geometry = calculateGeometry(photo, doc);
  const unit = Math.min(width, height) / 1000;
  return { width: Math.round(geometry.width * unit), height: Math.round(geometry.height * unit) };
}

// Keep import order. Balance the sum of aspect ratios, not the number of
// files: one panorama can occupy a row next to a row of vertical portraits.
function splitRows(sizes: Size[], arrangement: SourceLayout) {
  const ratios = sizes.map((s) => s.width / s.height);
  let sum = ratios.reduce((a, b) => a + b, 0);
  const count =
    arrangement === "horizontal"
      ? 1
      : arrangement === "vertical"
        ? sizes.length
        : Math.min(sizes.length, Math.max(1, Math.round(Math.sqrt(sum))));
  const rows = [];
  for (let first = 0; first < sizes.length; ) {
    const remaining = count - rows.length;
    const target = sum / remaining;
    let end = first + 1,
      ratio = ratios[first],
      height = sizes[first].height;
    while (end <= sizes.length - remaining) {
      if (remaining > 1 && Math.abs(ratio - target) <= Math.abs(ratio + ratios[end] - target)) break;
      ratio += ratios[end];
      height = Math.min(height, sizes[end].height);
      end++;
    }
    rows.push({ first, end, ratio, height });
    sum -= ratio;
    first = end;
  }
  return rows;
}

// Compute at source resolution: match heights within a row, match widths
// between rows. The limiting row determines the largest width which needs
// no upsampling. Borders, gutters and captions are additional pixels.
export function sourcePlan(layout: ContactSheetLayout, sizes: Size[]): SheetPlan {
  if (!layout.sourceLayout || !sizes.length) return { layout };
  if (
    sizes.some(
      (s) => !Number.isFinite(s.width) || !Number.isFinite(s.height) || s.width <= 0 || s.height <= 0,
    )
  )
    return { layout, issue: "无法取得原片尺寸，请检查拼图中的照片。" };
  const { gap, margin } = layout;
  const rows = splitRows(sizes, layout.sourceLayout);
  const rowsWithGaps = rows.map((row) => ({ ...row, between: (row.end - row.first - 1) * gap }));
  const rawWidth = rowsWithGaps.reduce(
    (limit, row) => Math.min(limit, Math.round(row.ratio * row.height) + row.between),
    Infinity,
  );
  const minWidth = rowsWithGaps.reduce((lower, row) => Math.max(lower, row.between + row.end - row.first), 1);
  const rowHeight = (w: number, r: (typeof rowsWithGaps)[number]) =>
    Math.min(r.height, Math.round((w - r.between) / r.ratio));
  function dimensions(w: number) {
    const width = w + margin * 2;
    const base = rowsWithGaps.reduce(
      (total, row) => total + rowHeight(w, row),
      margin * 2 + (rows.length - 1) * gap,
    );
    let height = base;
    // Caption height depends on the shorter edge of the final canvas.
    if (layout.caption)
      for (let i = 0; i <= 22; i++) {
        const next = base + captionHeight({ ...layout, width, height }) * rows.length;
        if (next === height) break;
        height = next;
      }
    return { width, height };
  }
  function fits(w: number) {
    const size = dimensions(w);
    return size.width <= longest && size.height <= longest && size.width * size.height <= area;
  }
  if (!fits(minWidth) || minWidth > rawWidth)
    return { layout, issue: "照片过多或间隔过大，请减小间隔、换一种排列或使用固定网格分页。" };
  let width = rawWidth;
  if (!fits(width)) {
    let lower = minWidth,
      upper = Math.min(width, longest);
    while (lower < upper) {
      const mid = Math.ceil((lower + upper) / 2);
      if (fits(mid)) lower = mid;
      else upper = mid - 1;
    }
    width = lower;
  }
  const resolved: ContactSheetLayout = {
    ...layout,
    columns: 1,
    rows: 1,
    pattern: "auto",
    ...dimensions(width),
  };
  const caption = captionHeight(resolved);
  const boxes: Box[] = [];
  let top = margin;
  for (const row of rowsWithGaps) {
    const height = rowHeight(width, row) + caption;
    const available = width - row.between;
    let ratio = 0,
      edge = 0;
    for (let i = row.first; i < row.end; i++) {
      ratio += sizes[i].width / sizes[i].height;
      const right = i === row.end - 1 ? available : Math.round((available * ratio) / row.ratio);
      boxes.push({ left: margin + edge + (i - row.first) * gap, top, width: right - edge, height });
      edge = right;
    }
    top += height + gap;
  }
  return {
    layout: resolved,
    boxes,
    original: width !== rawWidth ? dimensions(rawWidth) : undefined,
    issue: cellSizeIssue(boxes, caption),
  };
}

export function planSheet(
  layout: ContactSheetLayout,
  photos: PhotoAsset[],
  documents: Record<string, EditorDocument>,
): SheetPlan {
  if (!layout.sourceLayout) return { layout };
  return sourcePlan(
    layout,
    photos.map((photo) => printSize(photo, layout.useTemplate ? documents[photo.id] : undefined)),
  );
}
