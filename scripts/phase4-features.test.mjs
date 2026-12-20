import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeTemplatesWithSources, sourceDisplayName } from '../src/template-sources.ts';
import { isValidEditorDocument } from '../src/builtin-template-catalog.ts';
import { applyTemplateMode, deriveOppositeOrientationLayout } from '../src/template-layout.ts';
import { adaptiveFrameSwatches } from '../src/photo-colors.ts';
import bundledPackage from '../src/data/bundled-template-package.json' with {type:'json'};
import { prepareOfficialCatalog } from '../src/official-templates.ts';
import { builtInTemplates, calculateGeometry, layerPosition, resolveLayerText } from '../src/editor-model.ts';
import { isDistributionSeparator, resolveDocumentLayout } from '../src/document-layout.ts';
import { graphicLayerDimensions, isGraphicSource } from '../src/layer-graphics.ts';
import { effectiveTemplateCategory, filterAndSortTemplates } from '../src/template-organization.ts';
import { contactSheetDocument } from '../src/contact-sheet.ts';
import { originalPreviewDocument } from '../src/result-preview-model.ts';
import { importTemplates } from '../src/template-library.ts';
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

test('official catalog ships dual-orientation templates across all 6 core styles with zero audit errors or warnings', () => {
  const list = builtInTemplates();
  assert.equal(list.length, JSON.parse(bundledPackage.index).templateCount);
  assert.equal(new Set(list.map((t) => t.id)).size, list.length);
  const byCategory = new Map();
  for (const tpl of list) {
    assert.equal(tpl.builtIn, true);
    assert.equal(tpl.sourceId, undefined);
    assert.equal(sourceDisplayName(tpl), '官方模板');
    assert.ok(tpl.layouts.landscape && tpl.layouts.portrait, `${tpl.id} must include both landscape and portrait`);
    // Multi-parameter EXIF bars must be individual native layers rather than combined smart-text templates.
    for (const layout of [tpl.layouts.landscape, tpl.layouts.portrait]) {
      for (const layer of layout.layers) {
        if (layer.source === 'custom' && layer.textOptions?.variables) {
          const refs = [...layer.customValue.matchAll(/\{([a-zA-Z0-9:]+)(?:\|[^}]+)?\}/g)].map((m) => m[1]);
          assert.ok(refs.length <= 1, `${tpl.id} still combines multiple EXIF fields in one layer: ${layer.customValue}`);
        }
      }
    }
    const category = effectiveTemplateCategory(tpl);
    byCategory.set(category, (byCategory.get(category) ?? 0) + 1);
    const report = auditTemplate(tpl);
    assert.deepEqual(report.errors, [], `Errors in ${tpl.id}: ${report.errors.join('; ')}`);
    assert.deepEqual(report.warnings, [], `Warnings in ${tpl.id}: ${report.warnings.join('; ')}`);
  }
  for (const category of ['minimal', 'film', 'editorial', 'blur', 'dark', 'social']) {
    assert.ok(byCategory.has(category), `Missing category: ${category}`);
    assert.equal(filterAndSortTemplates(list, {category}).length, byCategory.get(category));
  }
  assert.equal(filterAndSortTemplates(list, { scope: 'official' }).length, list.length);
  const recommended = filterAndSortTemplates(list, { scope: 'official', query: '精选' });
  assert.ok(recommended.length > 0);
  assert.deepEqual(recommended, list.filter(t => t.tags?.includes("精选")));
  assert.ok(recommended.every(template => template.tags.includes('精选')));
});

test('LUMIX layouts follow the photo and leave no branding or labels on a blank photo', () => {
  const list = builtInTemplates();
  const lab = filterAndSortTemplates(list, { query: 'LUMIX Lab' });
  assert.equal(lab.length, 4);
  for (const query of ['松下', 'lumixlab']) {
    assert.deepEqual(filterAndSortTemplates(list, { query }), lab);
  }
  const photo = { ...samplePhoto, metadata: { make: 'Panasonic', model: 'DC-S5M2', camera: 'Panasonic DC-S5M2' } };
  for (const template of lab) {
    for (const doc of Object.values(template.layouts)) {
      assert.deepEqual(doc.layers.map(l => resolveLayerText(l, { ...samplePhoto, metadata: {} })).filter(Boolean), []);
      const labels = doc.layers.map(l => resolveLayerText(l, photo));
      assert.ok(labels.some(label => label.includes('LUMIX')));
      assert.ok(labels.some(label => label.includes('DC-S5M2')));
      assert.ok(!labels.some(label => label.includes('Panasonic')));
      // A square photo is the narrowest case in short-edge units for both layouts.
      const row = doc.distributions.find(rule => rule.layerIds.includes('iso'));
      const maximumWidth = row.layerIds.reduce((sum, id) =>
        sum + doc.layers.find(layer => layer.id === id).textOptions.maxWidth * 10, 0);
      assert.ok(row.range.ratio * 1000 - maximumWidth >= 5 * (row.layerIds.length - 1));
      const brand = doc.layers.find(l => l.id === 'brand');
      if (template.id === 'curated-lab-soft') continue;
      assert.ok(brand);
      assert.equal(resolveLayerText(brand, photo), 'LUMIX');
      assert.equal(resolveLayerText(brand, samplePhoto), 'FUJIFILM');
      assert.equal(resolveLayerText(brand, { ...photo, overrides: { make: 'Studio' } }), 'STUDIO');
      assert.equal(resolveLayerText(brand, { ...photo, metadata: { make: 'Panasonic' } }), 'PANASONIC');
    }
  }
});

test('applyTemplateMode supports frame-only and layers-only partial application cleanly', () => {
  const official = builtInTemplates();
  const darkGold = official.find((t) => t.id === 'curated-dark-obsidian-gold');
  const pantone = official.find((t) => t.id === 'curated-editorial-pantone-card');
  const current = structuredClone(builtInTemplates().find((t) => t.id === 'blur-bottom').layouts.landscape);
  assert.equal(current.regions.bottom.enabled, false);

  // Frame-only swaps frame & regions while retaining current layers
  const frameOnly = applyTemplateMode(current, darkGold, samplePhoto, 'frame');
  assert.equal(frameOnly.frame.color, darkGold.layouts.landscape.frame.color);
  assert.equal(frameOnly.frame.photoBorderWidth, 2);
  assert.equal(frameOnly.frame.photoBorderColor, '#C8A96E');
  assert.deepEqual(frameOnly.layers.map((l) => l.id), current.layers.map((l) => l.id));
  assert.equal(isValidEditorDocument(frameOnly), true);

  // Frame-only preserves enabled margin regions that host existing visible layers
  const bottomCanvas = structuredClone(builtInTemplates().find((t) => t.id === 'solid-white').layouts.landscape);
  const canvasOnlyTpl = builtInTemplates().find((t) => t.id === 'blur-bottom');
  const keepBottom = applyTemplateMode(bottomCanvas, canvasOnlyTpl, samplePhoto, 'frame');
  assert.equal(keepBottom.frame.type, 'blur');
  assert.equal(keepBottom.regions.bottom.enabled, true);

  // Layers-only keeps current blur frame, replaces layers, and auto-enables bottom region needed by incoming layers
  const layersOnly = applyTemplateMode(current, pantone, samplePhoto, 'layers');
  assert.equal(layersOnly.frame.type, 'blur');
  assert.equal(layersOnly.frame.radius, current.frame.radius);
  assert.equal(layersOnly.regions.bottom.enabled, true);
  assert.ok(layersOnly.layers.some((l) => l.source === 'paletteStrip'));
  assert.equal(isValidEditorDocument(layersOnly), true);
});

test('deriveOppositeOrientationLayout scales wide shapes, palette strips, and text widths safely', () => {
  const splitRule = builtInTemplates().find((t) => t.id === 'curated-minimal-split-rule');
  const derivedPortrait = deriveOppositeOrientationLayout(splitRule.layouts.landscape, 'portrait');
  assert.equal(isValidEditorDocument(derivedPortrait), true);
  const line = derivedPortrait.layers.find((l) => l.id === 'hairline');
  assert.ok(line.shapeOptions.width <= 1020, `Wide horizontal divider did not scale down: ${line.shapeOptions.width}`);

  const derivedLandscape = deriveOppositeOrientationLayout(splitRule.layouts.portrait, 'landscape');
  assert.equal(isValidEditorDocument(derivedLandscape), true);
  const wideLine = derivedLandscape.layers.find((l) => l.id === 'hairline');
  assert.ok(wideLine.shapeOptions.width >= 1400, `Divider did not expand for landscape: ${wideLine.shapeOptions.width}`);

  // maxWidth: 0 ("unlimited") must stay 0 and never be clamped to 20 when deriving landscape
  const unlimited = structuredClone(splitRule.layouts.portrait);
  unlimited.layers[1].textOptions = { maxWidth: 0 };
  const derivedUnlimited = deriveOppositeOrientationLayout(unlimited, 'landscape');
  assert.equal(derivedUnlimited.layers[1].textOptions.maxWidth, 0);
});

test('contactSheetDocument and originalPreviewDocument strip photo inner borders', () => {
  const bordered = structuredClone(builtInTemplates().find((t) => t.id === 'curated-dark-obsidian-gold').layouts.landscape);
  assert.equal(bordered.frame.photoBorderWidth, 2);
  const sheetDoc = contactSheetDocument(bordered, false);
  assert.equal(sheetDoc.frame.photoBorderWidth, undefined);
  assert.equal(sheetDoc.frame.photoBorderColor, undefined);
  const origDoc = originalPreviewDocument(bordered);
  assert.equal(origDoc.frame.photoBorderWidth, undefined);
  assert.equal(origDoc.frame.photoBorderColor, undefined);
});

test('re-importing an official template avoids ID collisions and mergeTemplatesWithSources deduplicates', () => {
  const official = builtInTemplates();
  const sample = official.find(t => t.id === 'curated-minimal-classic-bar');
  const imported = importTemplates(official, [{ template: sample, choice: 'copy' }]);
  const copy = imported.templates.at(-1);
  assert.notEqual(copy.id, sample.id);
  const merged = mergeTemplatesWithSources([...imported.templates, sample], []);
  assert.equal(new Set(merged.map((t) => t.id)).size, merged.length);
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
  const sample = structuredClone(builtInTemplates().find((t) => t.id === 'curated-blur-cinema-palette'));
  const catalog = prepareOfficialCatalog([sample], sample.id, '2026.12.1', 4);
  const out = catalog.templates[0].layouts.landscape;
  assert.equal(out.frame.photoBorderWidth, 1.5);
  assert.equal(out.frame.photoBorderColor, '#EAE7E1');
  assert.equal(out.layers.find((l) => l.source === 'paletteStrip')?.paletteOptions?.count, 5);
  assert.equal(out.layers.find((l) => l.id === 'camera')?.letterSpacing, 0.14);
});

test('resolveDocumentLayout prunes redundant distribution separators on partial or empty EXIF and stays idempotent', () => {
  const classic = builtInTemplates().find((t) => t.id === 'curated-minimal-classic-bar').layouts.landscape;
  const measure = (layer, text) =>
    isGraphicSource(layer.source)
      ? graphicLayerDimensions(layer)
      : { width: Math.max(0, text.length * layer.fontSize * 0.6), height: layer.fontSize };

  const visibleRowTexts = (metadata) => {
    const ph = { ...samplePhoto, metadata };
    const resolved = resolveDocumentLayout(classic, ph, measure);
    // Idempotency check
    const twice = resolveDocumentLayout(resolved, ph, measure);
    assert.deepEqual(
      twice.layers.map((l) => ({ id: l.id, visible: l.visible, x: Number(l.x.toFixed(6)) })),
      resolved.layers.map((l) => ({ id: l.id, visible: l.visible, x: Number(l.x.toFixed(6)) })),
    );
    return resolved.layers
      .filter((l) => l.groupId === 'exif-group' && l.visible)
      .map((l) => l.shapeOptions?.kind === 'dot' ? '·' : resolveLayerText(l, ph))
      .filter((t) => t.trim());
  };

  assert.deepEqual(visibleRowTexts(samplePhoto.metadata), ['55mm', '·', 'f/1.7', '·', '1/500s', '·', 'ISO100']);
  // Missing middle field (shutter): collapses duplicate dot cleanly
  assert.deepEqual(
    visibleRowTexts({ focalLength: '55mm', aperture: 'f/1.7', iso: 'ISO100' }),
    ['55mm', '·', 'f/1.7', '·', 'ISO100'],
  );
  // Missing leading + trailing fields: drops leading/trailing dots
  assert.deepEqual(visibleRowTexts({ aperture: 'f/1.7', shutter: '1/500s' }), ['f/1.7', '·', '1/500s']);
  // Single remaining EXIF field: drops all dots
  assert.deepEqual(visibleRowTexts({ focalLength: '55mm' }), ['55mm']);
  // Empty EXIF: drops all dots (zero orphan dots)
  assert.deepEqual(visibleRowTexts({}), []);
});

test('official templates restore dot separators cleanly and maintain strict multi-aspect alignment', () => {
  const measure = (layer, text) =>
    isGraphicSource(layer.source)
      ? graphicLayerDimensions(layer)
      : { width: Math.max(0, text.length * layer.fontSize * 0.6), height: layer.fontSize };
  const boxOf = (doc, ph, id) => {
    const geom = calculateGeometry(ph, doc);
    const layer = doc.layers.find((l) => l.id === id);
    const pos = layerPosition(layer, geom);
    const dims = measure(layer, resolveLayerText(layer, ph));
    return { left: pos.x - dims.width / 2, right: pos.x + dims.width / 2, cx: pos.x };
  };

  const list = builtInTemplates();
  // Date-only, uncaptioned and spaced rows intentionally omit the separators.
  const withDots = list.filter((t) =>
    t.layouts.landscape.layers.some((l) => isDistributionSeparator(l) && l.shapeOptions?.kind === 'dot'),
  );
  assert.equal(withDots.length, 27);
  for (const [layout,count] of [['landscape',89],['portrait',78]]) {
    const layers = list.flatMap(t => t.layouts[layout].layers);
    assert.equal(layers.filter(l => l.shapeOptions?.kind === 'dot').length, count);
    assert.ok(!layers.some(l => l.source === 'custom' && l.customValue === '·'));
  }
  assert.ok(isDistributionSeparator({source:'custom',customValue:'·'}));
  assert.ok(withDots.some(t => t.id === 'curated-minimal-classic-bar'));
  for (const template of withDots) {
    const doc = template.layouts.landscape;
    for (const dot of doc.layers.filter(isDistributionSeparator)) {
      assert.ok(doc.distributions.some(rule => rule.layerIds.includes(dot.id)), template.id);
    }
  }

  // Zero leaked separator dots on empty EXIF in both orientations.
  const emptyPhoto = { ...samplePhoto, metadata: {} };
  for (const tpl of list) {
    for (const orient of ['landscape', 'portrait']) {
      const resolved = resolveDocumentLayout(tpl.layouts[orient], emptyPhoto, measure);
      const leaked = resolved.layers.filter((l) => l.visible && isDistributionSeparator(l));
      assert.equal(leaked.length, 0, `${tpl.id} (${orient}) leaked separator dot on empty EXIF`);
    }
  }

  // Verify dark-studio-spec 2x2 grid & left column alignment across 4:3, 3:2, 16:9, and 2:3 photos
  const studio = list.find((t) => t.id === 'curated-dark-studio-spec');
  const pillTpl = list.find((t) => t.id === 'curated-blur-dual-pill');
  const lumixMeta = {
    make: 'Panasonic',
    model: 'DC-S5M2',
    camera: 'Panasonic DC-S5M2',
    lens: 'LUMIX S 20-60/F3.5-5.6',
    focalLength: '60mm',
    aperture: 'f/2.8',
    shutter: '1/60s',
    iso: 'ISO160',
    capturedAt: '2026:12:14 10:18:00',
  };
  for (const [orient, width, height] of [
    ['landscape', 1600, 1200],
    ['landscape', 1800, 1200],
    ['landscape', 1920, 1080],
    ['portrait', 1200, 1800],
  ]) {
    const ph = { ...samplePhoto, width, height, metadata: lumixMeta };
    const resolvedStudio = resolveDocumentLayout(studio.layouts[orient], ph, measure);
    const cam = boxOf(resolvedStudio, ph, 'camera');
    const lens = boxOf(resolvedStudio, ph, 'lens');
    const focal = boxOf(resolvedStudio, ph, 'focal');
    const ap = boxOf(resolvedStudio, ph, 'aperture');
    const shutter = boxOf(resolvedStudio, ph, 'shutter');
    const iso = boxOf(resolvedStudio, ph, 'iso');
    assert.ok(Math.abs(cam.left - lens.left) < 1e-6, `${orient} ${width}x${height}: camera/lens left misaligned`);
    assert.ok(Math.abs(focal.left - shutter.left) < 1e-6, `${orient} ${width}x${height}: col1 left misaligned`);
    assert.ok(Math.abs(ap.right - iso.right) < 1e-6, `${orient} ${width}x${height}: col2 right misaligned`);

    const resolvedPill = resolveDocumentLayout(pillTpl.layouts[orient], ph, measure);
    const pill = boxOf(resolvedPill, ph, 'pill');
    const pFocal = boxOf(resolvedPill, ph, 'focal');
    const pIso = boxOf(resolvedPill, ph, 'iso');
    const textCx = (pFocal.left + pIso.right) / 2;
    assert.ok(Math.abs(textCx - pill.cx) < 1e-6, `${orient} ${width}x${height}: pill text not centered`);
  }
});
