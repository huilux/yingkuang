import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const icon = name => readFileSync(`src-tauri/icons/${name}`);
const preview = readFileSync('assets/branding/app-icon.png');

function checkPng(bytes, size) {
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(bytes.readUInt32BE(16), size);
  assert.equal(bytes.readUInt32BE(20), size);
}

test('app icon source, preview and desktop paths agree', () => {
  const svg = readFileSync('assets/branding/app-icon.svg', 'utf8').replaceAll('\r\n', '\n');
  assert.equal(createHash('sha256').update(svg).digest('hex'),
    'e2b590f9f941f0798deac5a1647ce43da19335af073dd66cf8df78e1b48137f3');
  checkPng(preview, 1024);
  assert.equal(createHash('sha256').update(preview).digest('hex'),
    'db4f7e36253e8c581228dacceb7abd3ef4fe2311114e12c0ff924c720664f65a');

  const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
  for (const path of config.bundle.icon) assert.ok(readFileSync(`src-tauri/${path}`).length);
  assert.ok(readFileSync('index.html', 'utf8').includes('/src-tauri/icons/32x32.png'));
  assert.ok(readFileSync('src/App.tsx', 'utf8').includes('../src-tauri/icons/128x128.png'));
  for (const size of [30, 44, 71, 89, 107, 142, 150, 284, 310]) {
    checkPng(icon(`Square${size}x${size}Logo.png`), size);
  }
  checkPng(icon('StoreLogo.png'), 50);
});

test('Windows icon has all six sizes and embeds the current 256px image', () => {
  const ico = icon('icon.ico');
  assert.equal(ico.readUInt32LE(0), 0x00010000);
  const sizes = [];
  for (let i = 0; i < ico.readUInt16LE(4); i++) {
    const entry = 6 + i * 16;
    const size = ico[entry] || 256;
    const offset = ico.readUInt32LE(entry + 12);
    const length = ico.readUInt32LE(entry + 8);
    const png = ico.subarray(offset, offset + length);
    assert.equal(ico[entry], ico[entry + 1]);
    assert.equal(png.length, length);
    checkPng(png, size);
    if (size === 256) assert.deepEqual(png, icon('128x128@2x.png'));
    sizes.push(size);
  }
  assert.deepEqual(sizes.sort((a, b) => a - b), [16, 24, 32, 48, 64, 256]);
});

test('macOS icon contains matching desktop images at every PNG scale', () => {
  const icns = icon('icon.icns');
  assert.equal(icns.toString('ascii', 0, 4), 'icns');
  assert.equal(icns.readUInt32BE(4), icns.length);
  // The Tauri CLI writes ICNS elements in no guaranteed order.
  const elements = new Map();
  for (let offset = 8; offset < icns.length;) {
    const size = icns.readUInt32BE(offset + 4);
    assert.ok(size > 8 && offset + size <= icns.length);
    elements.set(icns.toString('ascii', offset, offset + 4), icns.subarray(offset + 8, offset + size));
    offset += size;
  }
  const sizes = { ic11: 32, ic12: 64, ic07: 128, ic08: 256, ic13: 256, ic09: 512, ic14: 512, ic10: 1024 };
  const images = { 256: icon('128x128@2x.png'), 512: icon('icon.png'), 1024: preview };
  for (const [type, size] of Object.entries(sizes)) {
    const png = images[size] ?? icon(`${size}x${size}.png`);
    checkPng(png, size);
    assert.deepEqual(elements.get(type), png, type);
  }
});
