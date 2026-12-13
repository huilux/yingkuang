// Presentation only. Use the actual, rounded output edges for each variant.
// The EXIF "dimensions" value printed on a photo deliberately stays untouched.
export type PixelSize = { width: number; height: number };

const integer = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 });

export function pixelTotal({ width, height }: PixelSize): number | undefined {
  const count = width * height;
  return width > 0 &&
    height > 0 &&
    Number.isSafeInteger(width) &&
    Number.isSafeInteger(height) &&
    Number.isSafeInteger(count)
    ? count
    : undefined;
}

export function pixelCount(size: PixelSize, exact = false) {
  const count = pixelTotal(size);
  if (!count) return "";
  if (exact || count < 10_000) return `${integer.format(count)} 像素`;
  const large = count >= 100_000_000;
  // Round integer pixel counts before converting units. A value such as
  // 1,759,500 would otherwise round down from 175.95 in binary floating point.
  const amount = large
    ? Math.round(count / 1_000_000) / 100
    : count < 1_000_000
      ? Math.round(count / 100) / 100
      : Math.round(count / 1000) / 10;
  return `${amount} ${large ? "亿" : "万"}像素`;
}

export function dimensions(size: PixelSize, units = true) {
  return `${size.width} × ${size.height}${units ? " px" : ""}`;
}

export function pixelLabel(size: PixelSize, exact = false) {
  const total = pixelCount(size, exact);
  return total ? `${dimensions(size)} · ${total}` : "尺寸待确认";
}

// Compact surfaces still expose the unrounded integer in a single tooltip.
export function pixelDetail(size: PixelSize) {
  const total = pixelTotal(size);
  return total && total >= 10_000 ? `${pixelLabel(size)}（${pixelCount(size, true)}）` : pixelLabel(size);
}
