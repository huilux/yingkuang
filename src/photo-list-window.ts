export const photoCardWidth = 116;
export const virtualPhotoThreshold = 100;

// The filmstrip has a caption except in the compact, image-only layout.
// Keep a 3:2 print usable when the user pulls the strip taller. All virtual
// slots and keyboard scroll offsets must use the same measured width.
export function filmstripCardWidth(height: number, textScale: number) {
  if (height > 0 && height <= 72) return Math.max(80, Math.round((height - 23) * 1.5 + 18));
  const captionWidth = photoCardWidth + Math.round((textScale - 1) * 100);
  // 8px top inset, 14px scrollbar clearance and a 23px caption with a 4px gap.
  return Math.max(captionWidth, Math.round((height - 49) * 1.5 + 18));
}

export function firstPhotoIndex(count: number, scrollLeft: number, cardWidth: number) {
  return Math.max(0, Math.min(count, Math.floor(scrollLeft / cardWidth)));
}

export function photoListWindow(
  count: number,
  scrollLeft: number,
  width: number,
  cardWidth = photoCardWidth,
) {
  const first = firstPhotoIndex(count, scrollLeft, cardWidth);
  return {
    start: Math.max(0, first - 4),
    end: Math.min(count, first + Math.max(1, Math.ceil(width / cardWidth)) + 4),
  };
}

// Work from the sorted list index: a distant thumbnail may not be mounted.
export function filmstripTarget(index: number, cardWidth: number, inset: number, width: number, scrollLeft: number) {
  const left = inset + index * cardWidth;
  const right = left + cardWidth;
  return {
    side: left < scrollLeft ? "left" : right > scrollLeft + width ? "right" : "visible",
    center: Math.max(0, (left + right - width) / 2),
  } as const;
}

export type FilmstripSide = ReturnType<typeof filmstripTarget>["side"];
