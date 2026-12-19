import type { ContactSheetLayout } from "../contact-sheet";
import type { PhotoAsset, WatermarkLayer } from "../types";
import type { ReviewRange, ReviewSets } from "../photo-scope";
import { photosInRange } from "../photo-scope.ts";

export const patterns = [
  "grid",
  "auto",
  "columns",
  "left",
  "top",
  "right",
  "bottom",
  "center",
  "mosaic",
  "feature",
] as const;
export type Pattern = (typeof patterns)[number];
export type LayoutStyle = Pattern | "row" | "column";
export type SourceLayout = "rows" | "horizontal" | "vertical";
export const splitHorizontal = (pattern?: LayoutStyle) => pattern === "left" || pattern === "right";
export const splitVertical = (pattern?: LayoutStyle) => pattern === "top" || pattern === "bottom";
export const hasLead = (pattern?: LayoutStyle) =>
  splitHorizontal(pattern) || splitVertical(pattern) || pattern === "center" || pattern === "feature";
export type PhotoFit = "cover" | "contain";
export type Placement = { x: number; y: number; zoom: number; fit: PhotoFit };
export type Cell = Placement & { left: number; top: number; width: number; height: number };
export type Composition = {
  ids?: string[];
  placements: Record<string, Placement>;
  marks: WatermarkLayer[];
};
export type CollageDraft = Composition & { layout: ContactSheetLayout; range: ReviewRange };
export const clampUnit = (n: number) => Math.max(0, Math.min(1, n));

export function orderedPhotos(sets: ReviewSets, range: ReviewRange, ids?: string[]) {
  if (!ids) return photosInRange(sets, range);
  const lookup = new Map(sets.all.map((photo) => [photo.id, photo]));
  return ids.flatMap((id) => lookup.get(id) ?? []);
}

export function gridFor(count: number): Pick<ContactSheetLayout, "rows" | "columns" | "pattern"> {
  if (count > 36) return { columns: 4, rows: 5, pattern: "grid" };
  const columns = Math.min(6, Math.ceil(Math.sqrt(Math.max(1, count))));
  return { columns, rows: Math.ceil(Math.max(count, 1) / columns), pattern: "auto" };
}

export function pageCapacity(layout: ContactSheetLayout) {
  if (layout.sourceLayout) return 10000;
  if (splitHorizontal(layout.pattern)) return layout.rows + 1;
  if (splitVertical(layout.pattern)) return layout.columns + 1;
  if (layout.pattern === "center") return 1 + layout.rows * 2;
  if (layout.pattern === "feature") return 1 + layout.columns + layout.rows;
  return layout.columns * layout.rows;
}
export function captionHeight(layout: ContactSheetLayout) {
  return layout.caption
    ? Math.max(12, Math.min(32, Math.floor(Math.min(layout.width, layout.height) / 80))) + 12
    : 0;
}

export function fitting(layout: ContactSheetLayout, saved?: Placement): Placement {
  const fit = layout.useTemplate !== false || layout.sourceLayout ? "contain" : (layout.fit ?? "contain");
  if (!saved || (layout.useTemplate !== false && saved.fit !== "contain"))
    return { x: 0.5, y: 0.5, zoom: 1, fit };
  return { x: saved.x, y: saved.y, zoom: saved.zoom, fit: saved.fit };
}

// Round boundaries, not sizes. Consecutive cells share exactly one gap, and
// the right/bottom edge lands on the requested margin even for odd pixels.
function span(size: number, count: number, index: number, gap: number) {
  const usable = size - (count - 1) * gap;
  const start = Math.round((usable * index) / count);
  return { at: start + index * gap, size: Math.round((usable * (index + 1)) / count) - start };
}

export function pageCells(layout: ContactSheetLayout, offsets: (Placement | undefined)[]): Cell[] {
  const { margin, gap, columns, rows, pattern } = layout;
  const count = offsets.length,
    width = layout.width - 2 * margin,
    height = layout.height - 2 * margin;
  return offsets.map((placement, i) => {
    const origin = fitting(layout, placement);
    function mainAxis(size: number) {
      const first = Math.round(((size - gap) * (layout.lead ?? 50)) / 100);
      return i === 0 ? { at: 0, size: first } : { at: first + gap, size: size - gap - first };
    }
    let x = { at: 0, size: width },
      y = { at: 0, size: height };
    if (splitHorizontal(pattern)) {
      if (count > 1) x = mainAxis(width);
      if (pattern === "right") x.at = width - x.at - x.size;
      if (i) y = span(height, count - 1, i - 1, gap);
    } else if (splitVertical(pattern)) {
      if (count > 1) y = mainAxis(height);
      if (pattern === "bottom") y.at = height - y.at - y.size;
      if (i) x = span(width, count - 1, i - 1, gap);
    } else if (pattern === "center" && count >= 3) {
      const middle = Math.round(((width - 2 * gap) * (layout.lead ?? 50)) / 100);
      const side = Math.floor((width - middle - 2 * gap) / 2);
      const second = side + middle + gap * 2;
      const firstCount = Math.floor(count / 2);
      if (!i) x = { at: side + gap, size: middle };
      else if (i <= firstCount) {
        x = { at: 0, size: side };
        y = span(height, firstCount, i - 1, gap);
      } else {
        x = { at: second, size: width - second };
        y = span(height, count - 1 - firstCount, i - firstCount - 1, gap);
      }
    } else if (pattern === "feature" && count >= 3) {
      // A large lead above a continuous bottom strip, plus a right rail.
      const rightCount = Math.max(1, Math.floor((count - 1) / 2));
      const w = Math.round(((width - gap) * (layout.lead ?? 62)) / 100);
      const h = Math.round(((height - gap) * (layout.lead ?? 62)) / 100);
      if (!i) {
        x.size = w;
        y.size = h;
      } else if (i <= rightCount) {
        x = { at: w + gap, size: width - w - gap };
        y = span(h, rightCount, i - 1, gap);
      } else {
        x = span(width, count - rightCount - 1, i - rightCount - 1, gap);
        y = { at: h + gap, size: height - h - gap };
      }
    } else if (pattern === "mosaic" && count > 2) {
      const perColumn = Math.ceil(count / 2);
      const column = i < perColumn ? 0 : 1;
      x = span(width, 2, column, gap);
      const n = column ? count - perColumn : perColumn;
      const index = column ? i - perColumn : i;
      // Alternate the weight of the first and last cell in each column.
      const available = height - gap * (n - 1);
      const weighted = (k: number) =>
        Math.round((available * (k + (column ? Number(k === n) : Number(k > 0)))) / (n + 1));
      y = { at: weighted(index) + gap * index, size: weighted(index + 1) - weighted(index) };
    } else if (pattern === "columns") {
      const cols = Math.ceil(count / rows);
      const per = Math.floor(count / cols);
      const extra = count % cols;
      const threshold = extra * (per + 1);
      const col = i < threshold ? Math.floor(i / (per + 1)) : extra + Math.floor((i - threshold) / per);
      x = span(width, cols, col, gap);
      y = span(height, per + Number(col < extra), i - col * per - Math.min(col, extra), gap);
    } else if (pattern === "feature" || pattern === "mosaic" || pattern === "center") {
      x = span(width, count, i, gap);
    } else if (pattern === "auto") {
      const numRows = Math.ceil(count / columns);
      const perRow = Math.floor(count / numRows);
      const extra = count % numRows;
      const threshold = extra * (perRow + 1);
      const row = i < threshold ? Math.floor(i / (perRow + 1)) : extra + Math.floor((i - threshold) / perRow);
      const start = row * perRow + Math.min(row, extra);
      x = span(width, perRow + Number(row < extra), i - start, gap);
      y = span(height, numRows, row, gap);
    } else {
      const row = Math.floor(i / columns);
      x = span(width, columns, i % columns, gap);
      y = span(height, rows, row, gap);
    }
    return { ...origin, left: x.at + margin, top: y.at + margin, width: x.size, height: y.size };
  });
}

// Decorated cells always use contain. Match the encoder's integer long
// edge, including a cell's zoom and the space reserved for its caption.
// Use the exact scale even when the shorter, encoded edge rounds up.
export function cellOutputWidth(
  cell: Pick<Cell, "width" | "height" | "zoom">,
  caption: number,
  source: { width: number; height: number },
) {
  const height = cell.height - caption;
  const edge = source.width >= source.height
    ? Math.min(cell.width, height * source.width / source.height)
    : Math.min(height, cell.width * source.height / source.width);
  const pixels = Math.max(1, Math.round(edge * cell.zoom));
  return pixels * source.width / Math.max(source.width, source.height);
}

export function photoBounds(cell: Cell, caption: number, source: { width: number; height: number }) {
  const sx = cell.width / source.width,
    sy = (cell.height - caption) / source.height;
  const scale = (cell.fit === "cover" ? Math.max(sx, sy) : Math.min(sx, sy)) * cell.zoom;
  const width = source.width * scale,
    height = source.height * scale;
  const travelX = cell.width - width,
    travelY = cell.height - caption - height;
  return { width, height, x: cell.left + cell.x * travelX, y: cell.top + cell.y * travelY, travelX, travelY };
}

export function panPlacement(
  cell: Cell,
  travel: { travelX: number; travelY: number },
  dx: number,
  dy: number,
): Placement {
  return {
    x: Math.abs(travel.travelX) < 0.01 ? cell.x : clampUnit(cell.x + dx / travel.travelX),
    y: Math.abs(travel.travelY) < 0.01 ? cell.y : clampUnit(cell.y + dy / travel.travelY),
    fit: cell.fit,
    zoom: cell.zoom,
  };
}

export function swapCells<T>(ids: T[], from: number, to: number) {
  if (from < 0 || from >= ids.length || to < 0 || to >= ids.length || from === to) return ids;
  const result = [...ids];
  [result[from], result[to]] = [result[to], result[from]];
  return result;
}

export function newMark(id: string, text = "", signature = false): WatermarkLayer {
  return {
    id,
    name: signature ? "图片签名" : "文字水印",
    source: signature ? "signatureImage" : "custom",
    customValue: text,
    region: "canvas",
    x: 0.5,
    y: 0.88,
    fontFamily: "Space Mono, Long Cang",
    fontWeight: 500,
    fontSize: signature ? 18 : 30,
    color: "#ffffff",
    opacity: 1,
    rotation: 0,
    visible: true,
  };
}
export const isPrintableMark = (mark: WatermarkLayer) =>
  mark.visible && (mark.source === "signatureImage" || !!mark.customValue.trim());
export const sheetSignature = (photos: PhotoAsset[]) => photos[0]?.profile?.signatureDataUrl;

export function cellSizeIssue(cells: Pick<Cell, "width" | "height">[], caption: number) {
  return cells.some((cell) => cell.width < 64 || cell.height - caption < 64)
    ? "格子小于 64 × 64 px，请减少照片、边距或间隔，或换用其他布局。"
    : "";
}
