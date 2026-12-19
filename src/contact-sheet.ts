import type { ExportItem } from "./export-workflow";
import type { EditorDocument, ExportSettings } from "./types";
import type { ExportJob } from "./export-presets";
import {
  pageCells,
  pageCapacity,
  isPrintableMark,
  type Cell,
  type Placement,
  type Pattern,
  type SourceLayout,
  patterns,
  splitHorizontal,
  splitVertical,
  captionHeight,
  cellSizeIssue,
  fitting,
} from "./collage/geometry.ts";
import type { WatermarkLayer } from "./types";
export type ContactSheetLayout = {
  pattern?: Pattern;
  sourceLayout?: SourceLayout;
  lead?: number;
  columns: number;
  rows: number;
  width: number;
  height: number;
  margin: number;
  gap: number;
  background: string;
  caption: boolean;
  useTemplate?: boolean;
  fit?: "contain" | "cover";
};
export type ContactSheet = {
  layout: ContactSheetLayout & { cells?: Cell[]; overlay?: boolean };
  items: ExportItem[];
  startIndex: number;
};
export const defaultContactSheet = (): ContactSheetLayout => ({
  columns: 2,
  rows: 2,
  width: 2400,
  height: 1800,
  margin: 60,
  gap: 30,
  background: "#ffffff",
  caption: false,
  useTemplate: false,
  fit: "cover",
});
export const contactSheetRatios = [
  { label: "横版 · 4:3", ratio: 4 / 3 },
  { label: "方形 · 1:1", ratio: 1 },
  { label: "竖版 · 3:4", ratio: 3 / 4 },
  { label: "横版 · 3:2", ratio: 3 / 2 },
  { label: "竖版 · 2:3", ratio: 2 / 3 },
  { label: "宽屏 · 16:9", ratio: 16 / 9 },
  { label: "竖屏 · 9:16", ratio: 9 / 16 },
  { label: "竖幅 · 4:5", ratio: 4 / 5 },
  { label: "横幅 · 5:4", ratio: 5 / 4 },
  { label: "冲印 · 5:7", ratio: 5 / 7 },
  { label: "冲印 · 7:5", ratio: 7 / 5 },
  { label: "A 系列 · 竖版", ratio: 210 / 297 },
  { label: "A 系列 · 横版", ratio: 297 / 210 },
  { label: "社交横幅 · 1.91:1", ratio: 1080 / 566 },
  { label: "全景 · 2:1", ratio: 2 },
  { label: "长图 · 1:2", ratio: 1 / 2 },
  { label: "超宽 · 21:9", ratio: 21 / 9 },
  { label: "竖长图 · 9:21", ratio: 9 / 21 },
  { label: "屏幕 · 16:10", ratio: 16 / 10 },
  { label: "屏幕 · 10:16", ratio: 10 / 16 },
];
export const contactSheetSizes = [
  1080, 1280, 1350, 1440, 1800, 1920, 2048, 2100, 2400, 2560, 3000, 3600, 3840, 4096, 4800, 6000, 7680,
];
export const formatPresets = [
  ["方形分享", 1080, 1080],
  ["竖版动态", 1080, 1350],
  ["竖屏故事", 1080, 1920],
  ["横版封面", 1080, 566],
  ["全高清", 1920, 1080],
  ["4K UHD", 3840, 2160],
  ["8K UHD", 7680, 4320],
  ["4 × 6 英寸", 1200, 1800],
  ["5 × 7 英寸", 1500, 2100],
  ["8 × 10 英寸", 2400, 3000],
  ["A4 竖版", 2480, 3508],
  ["A3 竖版", 3508, 4961],
] as const;
export function contactSheetDimensions(ratio: number, longEdge: number) {
  return ratio >= 1
    ? { width: longEdge, height: Math.round(longEdge / ratio) }
    : { width: Math.round(longEdge * ratio), height: longEdge };
}
export function contactSheetDocument(source: EditorDocument, useTemplate = true): EditorDocument {
  if (useTemplate) return source;
  const document: EditorDocument = structuredClone({ ...source, layers: [] });
  delete document.alignments;
  delete document.distributions;
  document.frame = {
    ...document.frame,
    type: "solid",
    canvasRatio: undefined,
    photoBorderWidth: undefined,
    photoBorderColor: undefined,
    paddingX: 0,
    paddingY: 0,
    radius: 0,
    shadow: 0,
  };
  for (const region of Object.values(document.regions)) region.enabled = false;
  return document;
}
export function contactSheetIssue(value: unknown): string {
  if (!value || typeof value !== "object") return "拼图设置无效";
  const layout = value as ContactSheetLayout;
  if (layout.sourceLayout !== undefined && !["rows", "horizontal", "vertical"].includes(layout.sourceLayout))
    return "请选择有效的原片排列";
  const edge = layout.sourceLayout ? 30000 : 12000;
  for (const [key, min, max] of [
    ["columns", 1, 6],
    ["rows", 1, 6],
    ["width", 64, edge],
    ["height", 64, edge],
    ["margin", 0, 500],
    ["gap", 0, 200],
  ] as const)
    if (!Number.isInteger(layout[key]) || layout[key] < min || layout[key] > max)
      return `拼图列/行须为 1–6，宽高 64–${edge}，边距 0–500，间隔 0–200，均须为整数`;
  if (
    layout.width * layout.height > (layout.sourceLayout ? 256_000_000 : 64_000_000) ||
    typeof layout.caption !== "boolean" ||
    !/^#[0-9a-f]{6}$/i.test(layout.background)
  )
    return layout.sourceLayout
      ? "拼图超出 2.56 亿像素或背景颜色无效"
      : "拼图最多 6400 万像素，背景须为有效颜色";
  if (
    (layout.useTemplate !== undefined && typeof layout.useTemplate !== "boolean") ||
    (layout.fit !== undefined && !["contain", "cover"].includes(layout.fit))
  )
    return "拼图照片样式或填充方式无效";
  if (
    layout.pattern !== undefined &&
    (!patterns.includes(layout.pattern) ||
      (splitHorizontal(layout.pattern) && layout.columns !== 2) ||
      (splitVertical(layout.pattern) && layout.rows !== 2))
  )
    return "请选择有效的拼图布局";
  if (layout.lead !== undefined && (!Number.isInteger(layout.lead) || layout.lead < 30 || layout.lead > 70))
    return "主图占比须为 30% 到 70% 的整数";
  // Source layout dimensions are derived from the photos, not the user's
  // previously selected fixed grid. Validate the actual boxes in sourcePlan.
  if (layout.sourceLayout) return "";
  const caption = layout.caption
    ? Math.max(12, Math.min(32, Math.floor(Math.min(layout.width, layout.height) / 80))) + 12
    : 0;
  if (
    (layout.width - 2 * layout.margin - (layout.columns - 1) * layout.gap) / layout.columns < 64 ||
    (layout.height - 2 * layout.margin - (layout.rows - 1) * layout.gap) / layout.rows - caption < 64
  )
    return "边距和间隔过大，每个格子至少须为 64 × 64 像素";
  const minor = Math.min(layout.lead ?? 50, 100 - (layout.lead ?? 50)) / 100;
  if (
    (splitHorizontal(layout.pattern) &&
      Math.floor((layout.width - 2 * layout.margin - layout.gap) * minor) < 64) ||
    (splitVertical(layout.pattern) &&
      Math.floor((layout.height - 2 * layout.margin - layout.gap) * minor) - caption < 64)
  )
    return "请减小边距、间隔或主图占比";
  return "";
}

type PageEdit = {
  prepareCell?: (child: ExportItem, index: number, cell: Cell, caption: number) => EditorDocument;
  placements: (Placement | undefined)[];
  boxes?: Pick<Cell, "left" | "top" | "width" | "height">[];
  suffix?: string;
  marks: WatermarkLayer[];
  signature?: string;
  startIndex?: number;
};
export function pageSuffix(suffix: string | undefined, index: number): string {
  return `${suffix ?? "-拼图"}-${String(index + 1).padStart(3, "0")}`;
}

export function buildContactSheetJobs(
  items: ExportItem[],
  settings: ExportSettings,
  layout: ContactSheetLayout,
  edit?: PageEdit,
): ExportJob[] {
  const issue = contactSheetIssue(layout);
  if (issue) throw Error(issue);
  if (!items.length || items.length > 10000 || items.some((item) => item.contactSheet))
    throw Error("请选择 1–10000 张照片，不能嵌套拼图");
  const capacity = pageCapacity(layout),
    pages: ExportItem[] = [];
  const marks = edit?.marks.filter(isPrintableMark) ?? [];
  const hasSignature = marks.some((mark) => mark.source === "signatureImage");
  if (hasSignature && !edit?.signature) throw Error("请先在个人署名中设置 PNG 签名");
  for (let start = 0; start < items.length; start += capacity) {
    const source = items[start];
    const document = contactSheetDocument(source.document, false);
    document.layers = structuredClone(marks);
    const children = items.slice(start, start + capacity).map((item) => ({
      ...structuredClone({ ...item, document: undefined }),
      document:
        layout.useTemplate === false
          ? contactSheetDocument(item.document, false)
          : structuredClone(item.document),
    }));
    if (layout.sourceLayout && edit?.boxes?.length !== children.length)
      throw Error("原片布局和选片数量不一致，请重新打开拼图");
    const cells =
      layout.sourceLayout && edit?.boxes
        ? edit.boxes.map((box, i) => ({ ...box, ...fitting(layout, edit.placements[i]) }))
        : pageCells(
            layout,
            children.map((_, i) => edit?.placements[start + i]),
          );
    const sizeIssue = cellSizeIssue(cells, captionHeight(layout));
    if (sizeIssue) throw Error(sizeIssue);
    if (edit?.prepareCell && layout.useTemplate !== false) {
      const caption = captionHeight(layout);
      for (const [i, child] of children.entries()) {
        child.document = edit.prepareCell(child, start + i, cells[i], caption);
      }
    }
    const startIndex = start + (edit?.startIndex ?? 0);
    pages.push({
      path: source.path,
      document,
      overrides: hasSignature ? { signatureImage: edit?.signature } : {},
      outputSuffix: pageSuffix(edit?.suffix, Math.floor(startIndex / capacity)),
      contactSheet: { layout: { ...layout, cells, overlay: marks.length > 0 }, items: children, startIndex },
    });
  }
  return [
    {
      name: "拼图",
      request: {
        items: pages,
        settings: {
          ...settings,
          size: "original",
          width: undefined,
          height: undefined,
          targetKb: undefined,
          minQuality: undefined,
          range: "all",
          metadata: "none",
          includeGps: false,
          suffix: "-拼图",
          suffixMode: "custom",
        },
      },
    },
  ];
}
