import { gridFor, splitHorizontal, splitVertical, type LayoutStyle } from "./geometry.ts";
import type { ContactSheetLayout } from "../contact-sheet";

export const grids = [
  [2, 2],
  [3, 3],
  [4, 5],
  [2, 1],
  [1, 2],
  [3, 1],
  [1, 3],
  [3, 2],
  [2, 3],
  [4, 2],
  [2, 4],
  [4, 3],
  [3, 4],
  [4, 4],
  [5, 4],
  [5, 5],
  [6, 4],
  [4, 6],
  [6, 6],
].map(([columns, rows]) => ({
  columns,
  rows,
  label: `${columns} 列 × ${rows} 行 · ${columns * rows} 张 / 页`,
}));

export const styles = [
  ["auto", "自动", 5],
  ["columns", "分栏", 5],
  ["row", "横拼", 3],
  ["column", "竖拼", 3],
  ["left", "主图左", 3],
  ["right", "主图右", 3],
  ["top", "主图上", 3],
  ["bottom", "主图下", 3],
  ["center", "居中", 5],
  ["mosaic", "错落", 4],
  ["feature", "画报", 5],
  ["grid", "网格", 9],
] as const;
export type Style = LayoutStyle;
export function presetLayout(
  style: Style,
  count: number,
): Pick<ContactSheetLayout, "columns" | "rows" | "pattern"> {
  const n = Math.max(1, count);
  const limit = (num: number) => Math.min(6, Math.max(1, num));
  const stack = limit(n - 1);
  if (style === "auto") return gridFor(n);
  if (splitHorizontal(style)) return { pattern: style, columns: 2, rows: stack };
  if (splitVertical(style)) return { pattern: style, columns: stack, rows: 2 };
  if (style === "columns") {
    const grid = gridFor(n);
    return { pattern: style, columns: grid.rows, rows: grid.columns };
  }
  if (style === "row") return { pattern: "grid", columns: limit(n), rows: 1 };
  if (style === "column") return { pattern: "grid", columns: 1, rows: limit(n) };
  if (style === "center") return { pattern: style, columns: 3, rows: limit(Math.ceil((n - 1) / 2)) };
  if (style === "feature")
    return { pattern: style, columns: limit(Math.ceil((n - 1) / 2)), rows: limit(Math.floor((n - 1) / 2)) };
  if (style === "mosaic") return { pattern: style, columns: 2, rows: limit(Math.ceil(n / 2)) };
  const grid = gridFor(n);
  return { ...grid, pattern: "grid" };
}

export function currentStyle(layout: ContactSheetLayout): Style {
  if (!layout.pattern || layout.pattern === "grid") {
    if (layout.rows === 1) return "row";
    if (layout.columns === 1) return "column";
    return "grid";
  }
  return layout.pattern;
}
