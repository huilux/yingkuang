import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { builtInTemplates } from '../src/editor-model.ts';
import { isValidEditorDocument } from '../src/builtin-template-catalog.ts';
import {
  defaultMarkOptions,
  defaultPaletteOptions,
  defaultShapeOptions,
  graphicLayerDimensions,
  resolvePaletteColors,
  vectorMarkPresets,
} from '../src/layer-graphics.ts';
import { photoPalette } from '../src/photo-colors.ts';
import { auditTemplate, writeProofSheet } from './template-audit.mjs';

test('Phase 3 graphic layers, typography options, and photo inner border validate cleanly', () => {
  const base = structuredClone(builtInTemplates()[0].layouts.landscape);
  base.frame.photoBorderWidth = 3;
  base.frame.photoBorderColor = '#EFECE6';
  base.layers[0].letterSpacing = 0.2;
  base.layers[0].lineHeight = 1.4;
  base.layers[0].textAlign = 'center';
  base.layers.push(
    {
      ...structuredClone(base.layers[0]),
      id: 'shape-1',
      name: '分割线',
      source: 'shape',
      customValue: '',
      shapeOptions: defaultShapeOptions(),
    },
    {
      ...structuredClone(base.layers[0]),
      id: 'palette-1',
      name: '电影色卡',
      source: 'paletteStrip',
      customValue: '',
      paletteOptions: defaultPaletteOptions(),
    },
    {
      ...structuredClone(base.layers[0]),
      id: 'mark-1',
      name: '光圈徽标',
      source: 'vectorMark',
      customValue: '',
      markOptions: defaultMarkOptions(),
    },
  );
  assert.equal(isValidEditorDocument(base), true);
  assert.deepEqual(graphicLayerDimensions(base.layers.at(-3)), { width: 240, height: 2 });
  assert.deepEqual(graphicLayerDimensions(base.layers.at(-2)), { width: 5 * 44 + 4 * 8, height: 16 });
  assert.deepEqual(graphicLayerDimensions(base.layers.at(-1)), { width: 48, height: 48 });
  assert.ok(vectorMarkPresets.length >= 8);

  // Reject out-of-range Phase 3 properties
  const badBorder = structuredClone(base);
  badBorder.frame.photoBorderWidth = 25;
  assert.equal(isValidEditorDocument(badBorder), false);

  const badMark = structuredClone(base);
  badMark.layers.at(-1).markOptions = { preset: 'trademark-brand', width: 48 };
  assert.equal(isValidEditorDocument(badMark), false);

  const badShape = structuredClone(base);
  badShape.layers.at(-3).shapeOptions = { kind: 'triangle', width: 100, height: 10 };
  assert.equal(isValidEditorDocument(badShape), false);
});

test('photoPalette extracts requested swatch count and relaxes distance on sparse scenes', () => {
  const pixels = new Uint8ClampedArray(16 * 4);
  for (let i = 0; i < 16; i++) {
    const base = i * 4;
    const tone = i < 6 ? [20, 40, 80] : i < 11 ? [210, 160, 80] : [70, 150, 95];
    pixels[base] = tone[0];
    pixels[base + 1] = tone[1];
    pixels[base + 2] = tone[2];
    pixels[base + 3] = 255;
  }
  const palette = photoPalette(pixels, 3);
  assert.equal(palette.length, 3);
  assert.equal(resolvePaletteColors({ ...defaultPaletteOptions(), count: 5 }, palette).length, 5);
});

test('template audit validates built-in catalog, catches low contrast, and writes a proof sheet', () => {
  const builtIns = builtInTemplates();
  const reports = builtIns.map((tpl) => auditTemplate(tpl));
  assert.equal(reports.reduce((sum, r) => sum + r.errors.length, 0), 0);

  const lowContrast = structuredClone(builtIns.find((t) => t.id === 'solid-white'));
  lowContrast.layouts.landscape.frame.color = '#FFFFFF';
  const visibleLayer = lowContrast.layouts.landscape.layers.find((l) => l.visible && l.region !== 'canvas');
  assert.ok(visibleLayer);
  visibleLayer.color = '#FAFAFA';
  const badReport = auditTemplate(lowContrast);
  assert.ok(badReport.warnings.some((w) => w.includes('对比度')));

  const dir = mkdtempSync(join(tmpdir(), 'yingkuang-audit-'));
  try {
    const out = writeProofSheet(
      builtIns.map((template) => ({ file: 'builtin', template })),
      reports,
      dir,
    );
    assert.ok(existsSync(out));
    const html = readFileSync(out, 'utf8');
    assert.ok(html.includes('映框模板批量审片表'));
    assert.ok(html.includes('<svg'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('optional frames work on screenshots and finished photos without EXIF or a personal profile', async () => {
  const {parseTemplateBackup} = await import('../src/template-library.ts');
  const {photoContentIssues} = await import('../src/photo-issues.ts');
  const pack = parseTemplateBackup(readFileSync('templates/no-exif.json', 'utf8'));
  assert.equal(pack.templates.length, 3);
  for (const template of pack.templates) {
    const report = auditTemplate(template);
    assert.deepEqual([...report.errors, ...report.warnings], []);
    assert.equal(template.builtIn, false);
    assert.ok(!builtInTemplates().some(item => item.id === template.id));
    for (const [width, height] of [[1170, 2532], [2560, 1440], [1080,1080]]) {
      const photo = {id:'shot', width, height, metadata:{}, fileName:'shot.png'};
      const doc = template.layouts[width >= height ? 'landscape' : 'portrait'];
      assert.deepEqual(photoContentIssues(photo, doc), []);
    }
  }
});
