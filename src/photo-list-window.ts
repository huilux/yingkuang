export const photoCardWidth = 136;
export const virtualPhotoThreshold = 100;

// The filmstrip has a caption except in the compact, image-only layout.
// Keep a 3:2 print usable when the user pulls the strip taller. All virtual
// slots and keyboard scroll offsets must use the same measured width.
export function filmstripCardWidth(height: number, textScale: number) {
  if (height > 0 && height <= 72) return Math.max(96, Math.round((height - 13) * 1.5 + 14));
  const captionWidth = photoCardWidth + Math.round((textScale - 1) * 100);
  return Math.max(captionWidth, Math.round((height - 37) * 1.5 + 14));
}

export function photoListWindow(
  count: number,
  scrollLeft: number,
  width: number,
  cardWidth = photoCardWidth,
) {
  const first = Math.max(0, Math.min(count, Math.floor(Math.max(0, scrollLeft) / cardWidth)));
  return {
    start: Math.max(0, first - 4),
    end: Math.min(count, first + Math.max(1, Math.ceil(width / cardWidth)) + 4),
  };
}
