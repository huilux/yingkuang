import test from 'node:test';
import assert from 'node:assert/strict';
import { curatedTemplates } from '../src/curated-templates.ts';
import { CURATED_SOURCE_ID, sourceDisplayName } from '../src/template-sources.ts';
import { isValidEditorDocument } from '../src/builtin-template-catalog.ts';
import { applyTemplateMode, deriveOppositeOrientationLayout } from '../src/template-layout.ts';
import { adaptiveFrameSwatches } from '../src/photo-colors.ts';
import { prepareOfficialCatalog } from '../src/official-templates.ts';
import { builtInTemplates } from '../src/editor-model.ts';
import { filterAndSortTemplates } from '../src/template-organization.ts';
import { auditTemplate } from './template-audit.mjs';

const samplePhoto = {
  id: 'p4-test',
  path: '',
  fileName: 'IMG_0001.JPG',
  width: 1500,
  height: 1000,
  megapixels: 1.5,
  thumbnailDataUrl: '/demo.jpg',
  metadata: {
    make: 'FUJIFILM',
    model: 'GFX100 II',
    camera: 'FUJIFILM GFX100 II',
    lens: 'GF55mmF1.7 R WR',
    focalLength: '55mm',
    aperture: 'f/1.7',
    shutter: '1/500s',
    iso: 'ISO100',
    capturedAt: '2026:08:22 18:42:10',
  },
};

test('curated gallery pack ships 24 dual-orientation templates across all 6 core styles with zero audit errors or warnings', () => {
  const list = curatedTemplates();
  assert.equal(list.length, 24);
  assert.equal(new Set(list.map((t) => t.id)).size, 24);
  const byCategory = new Map();
  for (const tpl of list) {
    assert.equal(tpl.builtIn, false);
    assert.equal(tpl.sourceId, CURATED_SOURCE_ID);
    assert.equal(sourceDisplayName(tpl), '精选扩展库');
    assert.ok(tpl.layouts.landscape && tpl.layouts.portrait, `${tpl.id} must include both landscape and portrait`);
    byCategory.set(tpl.category, (byCategory.get(tpl.category) ?? 0) + 1);
    const report = auditTemplate(tpl);
    assert.deepEqual(report.errors, [], `Errors in ${tpl.id}: ${report.errors.join('; ')}`);
    assert.deepEqual(report.warnings, [], `Warnings in ${tpl.id}: ${report.warnings.join('; ')}`);
  }
  for (const cat of ['minimal', 'film', 'editorial', 'blur', 'dark', 'social']) {
    assert.equal(byCategory.get(cat), 4, `Expected 4 curated templates in ${cat}`);
  }
  const filtered = filterAndSortTemplates([...builtInTemplates(), ...list], { scope: 'curated' });
  assert.equal(filtered.length, 24);
});

test('applyTemplateMode supports frame-only and layers-only partial application cleanly', () => {
  const curated = curatedTemplates();
  const darkGold = curated.find((t) => t.id === 'curated-dark-obsidian-gold');
  const pantone = curated.find((t) => t.id === 'curated-editorial-pantone-card');
  const current = structuredClone(builtInTemplates().find((t) => t.id === 'blur-bottom').layouts.landscape);
  assert.equal(current.regions.bottom.enabled, false);

  // Frame-only swaps frame & regions while retaining current layers
  const frameOnly = applyTemplateMode(current, darkGold, samplePhoto, 'frame');
  assert.equal(frameOnly.frame.color, darkGold.layouts.landscape.frame.color);
  assert.equal(frameOnly.frame.photoBorderWidth, 2);
  assert.equal(frameOnly.frame.photoBorderColor, '#C8A96E');
  assert.deepEqual(frameOnly.layers.map((l) => l.id), current.layers.map((l) => l.id));
  assert.equal(isValidEditorDocument(frameOnly), true);

  // Layers-only keeps current blur frame, replaces layers, and auto-enables bottom region needed by incoming layers
  const layersOnly = applyTemplateMode(current, pantone, samplePhoto, 'layers');
  assert.equal(layersOnly.frame.type, 'blur');
  assert.equal(layersOnly.frame.radius, current.frame.radius);
  assert.equal(layersOnly.regions.bottom.enabled, true);
  assert.ok(layersOnly.layers.some((l) => l.source === 'paletteStrip'));
  assert.equal(isValidEditorDocument(layersOnly), true);
});

test('deriveOppositeOrientationLayout scales wide shapes, palette strips, and text widths safely', () => {
  const splitRule = curatedTemplates().find((t) => t.id === 'curated-minimal-split-rule');
  const derivedPortrait = deriveOppositeOrientationLayout(splitRule.layouts.landscape, 'portrait');
  assert.equal(isValidEditorDocument(derivedPortrait), true);
  const line = derivedPortrait.layers.find((l) => l.id === 'hairline');
  assert.ok(line.shapeOptions.width <= 1020, `Wide horizontal divider did not scale down: ${line.shapeOptions.width}`);

  const derivedLandscape = deriveOppositeOrientationLayout(splitRule.layouts.portrait, 'landscape');
  assert.equal(isValidEditorDocument(derivedLandscape), true);
  const wideLine = derivedLandscape.layers.find((l) => l.id === 'hairline');
  assert.ok(wideLine.shapeOptions.width >= 1400, `Divider did not expand for landscape: ${wideLine.shapeOptions.width}`);
});

test('adaptiveFrameSwatches derives 4 valid harmonized museum/Morandi matte colors', () => {
  const swatches = adaptiveFrameSwatches(['#1A4B8C', '#D89A46', '#46B464']);
  assert.equal(swatches.length, 4);
  for (const swatch of swatches) {
    assert.match(swatch.color, /^#[0-9A-F]{6}$/);
    assert.ok(swatch.label.length > 0);
  }
  const lum = (hex) => parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16) + parseInt(hex.slice(5, 7), 16);
  assert.ok(lum(swatches[0].color) > lum(swatches[1].color));
  assert.ok(lum(swatches[1].color) > lum(swatches[2].color));
  assert.ok(lum(swatches[2].color) > lum(swatches[3].color));
  assert.deepEqual(adaptiveFrameSwatches([]), []);
});

test('prepareOfficialCatalog preserves Phase 3 frame borders, typography, and graphic layers', () => {
  const sample = structuredClone(curatedTemplates().find((t) => t.id === 'curated-blur-cinema-palette'));
  const catalog = prepareOfficialCatalog([sample], sample.id, '2026.12.1', 4);
  const out = catalog.templates[0].layouts.landscape;
  assert.equal(out.frame.photoBorderWidth, 1.5);
  assert.equal(out.frame.photoBorderColor, '#EAE7E1');
  assert.equal(out.layers.find((l) => l.source === 'paletteStrip')?.paletteOptions?.count, 5);
  assert.equal(out.layers.find((l) => l.id === 'camera')?.letterSpacing, 0.14);
});
