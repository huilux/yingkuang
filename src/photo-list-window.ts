import type { PhotoAsset } from "./types";

export const virtualPhotoThreshold = 100;
export const shotNumber = /(\d{3,6})(\.(?:jpe?g|png))$/i;

// Only drop a shared camera prefix when the shot numbers distinguish the
// entire series. Mixed batches keep their filenames wherever space permits.
export function numberedSeries(photos: readonly Pick<PhotoAsset, "fileName">[]) {
  if (photos.length < 2) return false;
  const numbers = new Set<string>();
  let pattern: string | undefined;
  for (const { fileName } of photos) {
    const match = shotNumber.exec(fileName);
    if (!match || numbers.has(match[1])) return false;
    const current = fileName.slice(0, match.index) + match[2];
    pattern ??= current;
    if (current !== pattern) return false;
    numbers.add(match[1]);
  }
  return true;
}

// Store the left edge of every slot, plus the final right edge. All scrolling
// and focus calculations use the same integer pixel positions as the DOM.
export function filmstripOffsets(
  photos: readonly Pick<PhotoAsset, "width" | "height">[],
  height: number,
  viewportWidth: number,
  textScale: number,
) {
  // Match the padding, caption row and separate scrollbar in filmstrip.css.
  const compact = height <= 72;
  const imageHeight = Math.max(1, height - (compact ? 23 : 49));
  const minimum = compact ? 30 : Math.ceil(24 + 27 * textScale);
  // Keep the gap uniform even when the checkbox and four digits need a
  // little more room below a 2:3 portrait at larger interface font sizes.
  const gap = compact ? 10 : Math.max(12, Math.min(24, minimum - Math.round(imageHeight * 2 / 3)));
  const maximum = Math.max(minimum, viewportWidth - 12);
  const edges = [0];
  for (const photo of photos) {
    const width = Math.round(imageHeight * photo.width / Math.max(1, photo.height));
    edges.push(edges[edges.length - 1] + Math.min(maximum, Math.max(minimum, width + gap)));
  }
  return edges;
}

function slotAt(edges: readonly number[], x: number) {
  let low = 0, high = edges.length - 1;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (edges[mid + 1] <= x) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function photoListWindow(edges: readonly number[], scrollLeft: number, width: number) {
  const left = Math.max(0, scrollLeft);
  return {
    start: Math.max(0, slotAt(edges, left) - 4),
    end: Math.min(edges.length - 1, slotAt(edges, left + Math.max(0, width - 1)) + 5),
  };
}

export function filmstripTarget(edges: readonly number[], index: number, inset: number, width: number, scrollLeft: number) {
  const left = inset + edges[index];
  const right = inset + edges[index + 1];
  return {
    side: left < scrollLeft ? "left" : right > scrollLeft + width ? "right" : "visible",
    center: Math.max(0, (left + right - width) / 2),
    reveal: left < scrollLeft ? edges[index] : Math.max(scrollLeft, right - width),
  } as const;
}

export type FilmstripSide = ReturnType<typeof filmstripTarget>["side"];
