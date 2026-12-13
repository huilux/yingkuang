import type { PhotoAsset } from "./types";

export type ReviewRange = "selected" | "all" | "filtered";
export type ReviewSets = {
  all: PhotoAsset[];
  selected: PhotoAsset[];
  filtered?: PhotoAsset[];
  hiddenSelected: number;
};

/** The filtered set preserves list order. Checked photos always use project order. */
export function reviewSets(all: PhotoAsset[], checked: ReadonlySet<string>, filtered?: PhotoAsset[]): ReviewSets {
  const selected = all.filter((photo) => checked.has(photo.id));
  const visibleCount = filtered?.filter((photo) => checked.has(photo.id)).length ?? selected.length;
  return { all, selected, filtered, hiddenSelected: selected.length - visibleCount };
}

export function photosInRange(sets: ReviewSets, range: ReviewRange) {
  return sets[range] ?? [];
}
