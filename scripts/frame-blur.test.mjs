import assert from 'node:assert/strict';
import test from 'node:test';
import { blurFrame } from '../src/frame-blur.ts';

function source(width, height, rgba) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set(rgba(x, y), 4 * (y * width + x));
  }
  return {width, height, data};
}

test('dark tones stay smooth through exposure and both blur kernels', () => {
  const ramp = source(512, 70, x => [x >> 3, x >> 3, x >> 3, 255]);
  for (const sigma of [0, 0.6, 3.9, 4, 12]) {
    const pixels = blurFrame({source: ramp, margin: 18, sigma, brightness: 55, color: '#FFFFFF'});
    const width = ramp.width - 36;
    assert.equal(pixels.length, width * (ramp.height - 36) * 4);
    assert.ok(pixels[4 * (width - 1)] - pixels[0] >= 35);
    for (let x = 1; x < width; x++) {
      const delta = pixels[x * 4] - pixels[(x - 1) * 4];
      assert.ok(delta >= 0 && delta <= 1, `Colour jump at x=${x}, sigma=${sigma}: ${delta}`);
    }
  }
});

test('preview matches the Rust tone and transparent frame colour fixtures', () => {
  const render = rgba => blurFrame({
    source: source(36, 28, () => rgba), margin: 5, sigma: 10, brightness: 75, color: '#c8c8c8',
  });
  for (const [rgba, expected] of [
    [[200, 100, 50, 255], [163, 82, 41, 255]],
    [[255, 0, 0, 0], [185, 186, 185, 255]],
  ]) {
    const pixels = render(rgba);
    for (let i = 0; i < pixels.length; i += 4) assert.deepEqual([...pixels.slice(i, i + 4)], expected);
  }
});

test('hidden RGB does not bleed into visible PNG edges', () => {
  const render = hidden => blurFrame({
    source: source(70, 40, (x, y) => x < 25 || y < 10 ? hidden : [25, 140, 70, 190]),
    margin: 8, sigma: 5, brightness: 110, color: '#2b3541',
  });
  const image = render([255, 0, 0, 0]);
  assert.deepEqual(image, render([0, 0, 255, 0]));
  assert.ok(image[1] < image[4 * 53 + 1]);
});
