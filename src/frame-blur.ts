// Keep this pipeline in sync with make_blurred_background in export.rs.
// Work one channel at a time so even a large template needs only two scratch
// planes. Intermediate colours must never go through an 8-bit linear surface.
export type FrameBlur = {
  source: ImageData;
  margin: number;
  sigma: number;
  brightness: number;
  color: string;
};

const toLinear = Float32Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});

// A row pass writes transposed pixels. The second pass uses the same loop
// on the other axis, returning the plane to its original orientation.
function boxPass(src: Float32Array, dst: Float32Array, w: number, h: number, radius: number) {
  const scale = 1 / (2 * radius + 1);
  for (let y = 0; y < h; y++) {
    const offset = y * w;
    let sum = src[offset] * (radius + 1);
    for (let i = 1; i <= radius; i++) sum += src[offset + Math.min(i, w - 1)];
    for (let x = 0; x < w; x++) {
      dst[x * h + y] = sum * scale;
      sum += src[offset + Math.min(w - 1, x + radius + 1)] - src[offset + Math.max(0, x - radius)];
    }
  }
}

function gaussianPass(src: Float32Array, dst: Float32Array, w: number, h: number, weights: number[]) {
  for (let y = 0; y < h; y++) {
    const offset = y * w;
    for (let x = 0; x < w; x++) {
      let sum = src[offset + x] * weights[0];
      for (let i = 1; i < weights.length; i++) {
        sum += weights[i] * (src[offset + Math.max(0, x - i)] + src[offset + Math.min(w - 1, x + i)]);
      }
      dst[x * h + y] = sum;
    }
  }
}

function blurPlane(plane: Float32Array, temp: Float32Array, width: number, height: number, sigma: number) {
  if (sigma <= 0) return;
  if (sigma < 4) {
    const radius = Math.max(1, Math.floor((sigma - 0.8) / 0.3 + 1.5));
    const kernel = Array.from({ length: radius + 1 }, (_, i) => Math.exp(-0.5 * (i / sigma) ** 2));
    const sum = 2 * kernel.reduce((a, b) => a + b) - kernel[0];
    const weights = kernel.map(value => value / sum);
    gaussianPass(plane, temp, width, height, weights);
    gaussianPass(temp, plane, height, width, weights);
    return;
  }
  // Match image::imageops::fast_blur's three boxes and odd radii.
  const small = Math.floor((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2);
  const count = Math.round(1.5 * (small + 2 - sigma * sigma / (small + 1)));
  for (let pass = 0; pass < 3; pass++) {
    const radius = (pass < count ? small : small + 1) | 1;
    boxPass(plane, temp, width, height, radius);
    boxPass(temp, plane, height, width, radius);
  }
}

export function blurFrame({ source, margin, sigma, brightness, color }: FrameBlur) {
  const { data, width, height } = source;
  const outWidth = width - margin * 2, outHeight = height - margin * 2;
  const result = new Uint8ClampedArray(outWidth * outHeight * 4);
  const plane = new Float32Array(width * height);
  const temp = new Float32Array(plane.length);
  const exposure = brightness / 100;
  const overlay = [16, 19, 18];
  let alpha: Float32Array | undefined;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] === 255) continue;
    // Transparent PNGs need premultiplied linear light. Opaque photos
    // don't need to allocate or filter an alpha plane.
    alpha = new Float32Array(plane.length);
    for (let p = 0; p < alpha.length; p++) alpha[p] = data[p * 4 + 3] / 255;
    blurPlane(alpha, temp, width, height, sigma);
    break;
  }

  for (let c = 0; c < 3; c++) {
    const base = parseInt(color.slice(1 + c * 2, 3 + c * 2), 16);
    for (let p = 0; p < plane.length; p++) {
      const linear = toLinear[data[p * 4 + c]];
      plane[p] = alpha ? linear * data[p * 4 + 3] / 255 : linear;
    }
    blurPlane(plane, temp, width, height, sigma);
    for (let y = 0; y < outHeight; y++) {
      let p = (y + margin) * width + margin;
      for (let x = 0; x < outWidth; x++, p++) {
        const a = alpha ? alpha[p] : 1;
        const light = a > 0 ? Math.max(0, Math.min(1, plane[p] * exposure / a)) : 0;
        const srgb = light <= 0.0031308 ? 12.92 * light : 1.055 * light ** (1 / 2.4) - 0.055;
        const composited = srgb * 255 * a + base * (1 - a);
        const index = (y * outWidth + x) * 4;
        result[index + c] = Math.round(composited * 0.92 + overlay[c] * 0.08);
        if (c === 0) result[index + 3] = 255;
      }
    }
  }
  return result;
}
