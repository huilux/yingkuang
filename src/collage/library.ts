import { resolveFontFamily } from "../font-families.ts";
import { contactSheetIssue, type ContactSheetLayout } from "../contact-sheet.ts";
import type { PhotoAsset, WatermarkLayer } from "../types";
import type { ReviewSets } from "../photo-scope";
import { orderedPhotos, type CollageDraft, type Placement } from "./geometry.ts";

// UI references use the current source path. A serialized composition only
// stores indices in session.paths. Portable copies and relinks preserve that
// order. A removed photo becomes a missing slot, never another photo.
export type StoredCollage<T = number> = {
  id: string;
  name: string;
  layout: ContactSheetLayout;
  members: { photo: T | null; placement?: Placement }[];
  marks: WatermarkLayer[];
};
export type DraftEntry = StoredCollage<string>;
export type DraftLibrary = { entries: DraftEntry[]; current?: string };
type SheetStorage = { paths: string[]; collages?: StoredCollage[]; activeCollage?: string };

const record = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const inRange = (v: unknown, low: number, high: number) =>
  typeof v === "number" && Number.isFinite(v) && v >= low && v <= high;
const idValid = (id: unknown): id is string => typeof id === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(id);
export const validTitle = (name: unknown): name is string =>
  typeof name === "string" && !!name.trim() && name.length <= 48 && !/[<>:"/\\|?*\u0000-\u001f]/u.test(name);
function validPosition(v: unknown): v is Placement {
  return (
    record(v) &&
    inRange(v.x, 0, 1) &&
    inRange(v.y, 0, 1) &&
    (v.fit === "contain" ? inRange(v.zoom, 0.2, 1) : v.fit === "cover" && inRange(v.zoom, 1, 4))
  );
}
function validMark(v: unknown): v is WatermarkLayer {
  return (
    record(v) &&
    idValid(v.id) &&
    typeof v.name === "string" &&
    v.name.length <= 120 &&
    typeof v.customValue === "string" &&
    v.customValue.length <= 2000 &&
    (v.source === "custom" || (v.source === "signatureImage" && !v.customValue)) &&
    v.region === "canvas" &&
    inRange(v.x, 0, 1) &&
    inRange(v.y, 0, 1) &&
    inRange(v.opacity, 0, 1) &&
    typeof v.fontFamily === "string" &&
    v.fontFamily.length <= 200 &&
    inRange(v.fontSize, 1, 1000) &&
    [400, 500, 600, 700].includes(Number(v.fontWeight)) &&
    typeof v.fontWeight === "number" &&
    [0, 90, -90].includes(Number(v.rotation)) &&
    typeof v.rotation === "number" &&
    typeof v.color === "string" &&
    /^#[a-f0-9]{6}$/i.test(v.color) &&
    typeof v.visible === "boolean"
  );
}
function check(condition: unknown): asserts condition {
  if (!condition) throw new Error("拼图草稿无效，请检查项目中的选片、布局和水印。");
}

// Rebuild only supported properties. An imported project cannot sneak
// image bytes, document copies or file paths into the mark or cell records.
function cleanMark(mark: WatermarkLayer): WatermarkLayer {
  const {
    id,
    name,
    source,
    customValue,
    x,
    y,
    fontFamily,
    fontWeight,
    fontSize,
    color,
    opacity,
    rotation,
    visible,
  } = mark;
  return {
    id,
    name,
    source,
    customValue,
    region: "canvas",
    x,
    y,
    fontFamily: resolveFontFamily(fontFamily),
    fontWeight,
    fontSize,
    color,
    opacity,
    rotation,
    visible,
  };
}
const layoutKeys = new Set<keyof ContactSheetLayout>([
  "columns",
  "rows",
  "width",
  "height",
  "margin",
  "gap",
  "background",
  "caption",
  "useTemplate",
  "fit",
  "sourceLayout",
  "pattern",
  "lead",
]);
function cleanLayout(value: unknown): ContactSheetLayout {
  check(!contactSheetIssue(value));
  // Whitelist without reordering fields so a restored and a live render
  // produce the exact same request and preview fingerprint.
  return Object.fromEntries(
    Object.entries(value as ContactSheetLayout).filter(([key]) =>
      layoutKeys.has(key as keyof ContactSheetLayout),
    ),
  ) as ContactSheetLayout;
}

export function parseCollages(value: unknown, pathCount: number): StoredCollage[] {
  check(Array.isArray(value));
  const used = new Set<string>();
  return value.map((sheet) => {
    check(record(sheet) && idValid(sheet.id) && !used.has(sheet.id) && validTitle(sheet.name));
    used.add(sheet.id);
    check(Array.isArray(sheet.members) && sheet.members.length > 0 && sheet.members.length <= 10000);
    const seen = new Set<number>();
    const members = sheet.members.map((member: unknown) => {
      check(record(member));
      const { photo, placement } = member;
      if (photo !== null) {
        check(
          typeof photo === "number" &&
            Number.isSafeInteger(photo) &&
            photo >= 0 &&
            photo < pathCount &&
            !seen.has(photo),
        );
        seen.add(photo);
      }
      if (placement === undefined) return { photo };
      check(validPosition(placement));
      const { x, y, fit, zoom } = placement;
      return { photo, placement: { x, y, fit, zoom } };
    });
    check(Array.isArray(sheet.marks) && sheet.marks.length <= 100 && sheet.marks.every(validMark));
    check(new Set(sheet.marks.map((mark) => mark.id)).size === sheet.marks.length);
    return {
      id: sheet.id,
      name: sheet.name,
      layout: cleanLayout(sheet.layout),
      members,
      marks: sheet.marks.map(cleanMark),
    };
  });
}

export function packLibrary(
  library: DraftLibrary | undefined,
  paths: string[],
): Pick<SheetStorage, "collages" | "activeCollage"> {
  if (!library?.entries.length) return {};
  const index = new Map(paths.map((p, i) => [p, i]));
  const collages = library.entries.map((sheet) => ({
    ...sheet,
    members: sheet.members.map(({ photo, placement }) => ({
      photo: photo === null ? null : (index.get(photo) ?? null),
      ...(placement ? { placement } : {}),
    })),
  }));
  return {
    collages,
    ...(library.current && collages.some((c) => c.id === library.current)
      ? { activeCollage: library.current }
      : {}),
  };
}

export function unpackLibrary(snapshot: SheetStorage): DraftLibrary {
  const entries = (snapshot.collages ?? []).map((sheet) => ({
    ...sheet,
    members: sheet.members.map(({ photo, placement }) => ({
      photo: photo === null ? null : (snapshot.paths[photo] ?? null),
      ...(placement ? { placement } : {}),
    })),
  }));
  return { entries, current: snapshot.activeCollage ?? entries[0]?.id };
}

export function captureCollage(id: string, name: string, draft: CollageDraft, sets: ReviewSets): DraftEntry {
  const photos = orderedPhotos(sets, draft.range, draft.ids);
  check(idValid(id) && validTitle(name) && photos.length && photos.length <= 10000);
  check(!draft.ids || draft.ids.length === photos.length);
  const layout = cleanLayout(draft.layout);
  check(draft.marks.length <= 100 && draft.marks.every(validMark));
  return {
    id,
    name,
    layout,
    marks: draft.marks.map(cleanMark),
    members: photos.map((p) => {
      const pos = draft.placements[p.id];
      check(!!p.path && (!pos || validPosition(pos)));
      if (!pos) return { photo: p.path };
      const { x, y, zoom, fit } = pos;
      return { photo: p.path, placement: { x, y, zoom, fit } };
    }),
  };
}
export function readCollage(entry: DraftEntry, byPath: ReadonlyMap<string, PhotoAsset>) {
  const photos: PhotoAsset[] = [];
  const placements: Record<string, Placement> = {};
  let missing = 0;
  for (const m of entry.members) {
    const photo = m.photo ? byPath.get(m.photo) : undefined;
    if (!photo) {
      missing++;
      continue;
    }
    photos.push(photo);
    if (m.placement) placements[photo.id] = m.placement;
  }
  const draft: CollageDraft = {
    range: "all",
    ids: photos.map((item) => item.id),
    layout: entry.layout,
    placements,
    marks: entry.marks,
  };
  return { draft, missing, photos };
}

export function nextDraftName(entries: DraftEntry[], base?: string) {
  const used = new Set(entries.map((entry) => entry.name));
  for (let n = 1; ; n++) {
    const name = base
      ? `${base.slice(0, 34)} 副本${n === 1 ? "" : " " + n}`
      : `拼图 ${String(n).padStart(2, "0")}`;
    if (!used.has(name)) return name;
  }
}
export function draftSuffix(name: string, index: number) {
  if (!validTitle(name)) throw new Error("请先修改拼图名称");
  return `-${String(index + 1).padStart(2, "0")}-${name.trim()}`;
}
