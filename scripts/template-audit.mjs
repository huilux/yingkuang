import { fitTextBlock } from '../src/text-options.ts';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { isValidTemplate, parseBuiltInCatalog } from '../src/builtin-template-catalog.ts';
import { parseTemplateBackup } from '../src/template-library.ts';
import { calculateGeometry, layerPosition, resolveLayerContent } from '../src/editor-model.ts';
import { resolveDocumentLayout, layoutIssues } from '../src/document-layout.ts';
import { isVisible } from '../src/canvas-camera.ts';
import { graphicLayerDimensions, isGraphicSource, isNonTextSource } from '../src/layer-graphics.ts';
import { suggestWatermarkInk } from '../src/watermark-contrast.ts';
import { effectiveTemplateCategory, categoryLabel, templateUsedFonts } from '../src/template-organization.ts';
import { isProfileSource } from '../src/personal-profile.ts';
import fontCatalog from '../src/font-catalog.json' with { type: 'json' };

const root = fileURLToPath(new URL('../', import.meta.url));
const builtinFontSet = new Set(fontCatalog.map((item) => item.family));

const standardPhoto = (landscape) => ({
  id: landscape ? 'audit-std-l' : 'audit-std-p',
  path: '',
  fileName: 'IMG_2026.JPG',
  width: landscape ? 1500 : 1000,
  height: landscape ? 1000 : 1500,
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
  profile: { name: 'Studio Author', copyright: '© 2026 Studio' },
});

const longExifPhoto = (landscape) => ({
  ...standardPhoto(landscape),
  id: landscape ? 'audit-long-l' : 'audit-long-p',
  fileName: 'HASSELBLAD_X2D_100C_STUDIO_PORTRAIT_0042.JPG',
  metadata: {
    make: 'HASSELBLAD',
    model: 'X2D 100C Earth Explorer Edition',
    camera: 'HASSELBLAD X2D 100C Earth Explorer',
    lens: 'XCD 2,5/55V + Extension Tube 16mm',
    focalLength: '55mm',
    focalLength35mm: '43mm',
    aperture: 'f/2.5',
    shutter: '1/1250s',
    iso: 'ISO6400',
    capturedAt: '2026:12:14 21:35:09',
  },
});

const noExifPhoto = (landscape) => ({
  id: landscape ? 'audit-empty-l' : 'audit-empty-p',
  path: '',
  fileName: 'WECHAT_IMAGE.JPG',
  width: landscape ? 1500 : 1000,
  height: landscape ? 1000 : 1500,
  megapixels: 1.5,
  thumbnailDataUrl: '/demo.jpg',
  metadata: {},
});

/** Fast deterministic metric estimator for headless Node auditing (no browser DOM required). */
function estimateLayerSize(layer, text) {
  if (isGraphicSource(layer.source)) return graphicLayerDimensions(layer);
  if (layer.source === 'signatureImage') {
    const w = layer.fontSize * 10;
    return { width: w, height: w * 0.4 };
  }
  if (!text?.trim()) return { width: 0, height: 0 };
  return fitTextBlock(text, layer, line => {
    const chars = [...line];
    const tracking = (layer.letterSpacing ?? 0) * Math.max(0, chars.length - 1);
    const advance = chars.reduce((width, c) => width + (c.codePointAt(0) >= 0x2e80 ? 1 : 0.62), 0);
    return Math.max(0, advance + tracking) * layer.fontSize;
  });
}

export function loadTemplatesForAudit(sourcePath) {
  const full = resolve(sourcePath);
  const files = statSync(full).isDirectory()
    ? readdirSync(full)
        .filter((name) => !name.startsWith('.') && name.toLowerCase().endsWith('.json'))
        .sort()
        .map((name) => resolve(full, name))
    : [full];

  const entries = [];
  for (const file of files) {
    const raw = readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed.format === 'yingkuang-builtin-templates') {
      entries.push(...parseBuiltInCatalog(parsed).templates.map((t) => ({ file, template: t })));
    } else if (parsed.format === 'yingkuang-template-backup') {
      entries.push(...parseTemplateBackup(raw).templates.map((t) => ({ file, template: t })));
    } else if (Array.isArray(parsed.templates)) {
      entries.push(...parsed.templates.map((t) => ({ file, template: t })));
    } else if (parsed && typeof parsed === 'object' && parsed.layouts) {
      entries.push({ file, template: parsed });
    } else {
      throw new Error(`Unsupported template JSON in ${file}`);
    }
  }
  return entries;
}

export function auditTemplate(template, file = '') {
  const errors = [];
  const warnings = [];

  if (!isValidTemplate(template)) {
    errors.push('模板未通过 Schema / 原生渲染边界校验 (isValidTemplate)');
    return { id: template?.id ?? 'unknown', name: template?.name ?? '未命名', file, errors, warnings, stats: null };
  }

  if (template.cover.startsWith('data:image/')) {
    warnings.push('模板封面包含本机 data:image/ 缩略图，公开分享前建议重置为 /demo.jpg');
  }

  if (!template.layouts.landscape || !template.layouts.portrait) {
    warnings.push(`仅配置了${template.layouts.landscape ? '横图' : '竖图'}布局，建议补齐横竖双方向布局`);
  }

  const usedFonts = templateUsedFonts(template);
  for (const font of usedFonts) {
    if (!builtinFontSet.has(font)) {
      warnings.push(`使用了非内置字体「${font}」，未导入该字体的设备将无法直接导出`);
    }
  }

  for (const orientation of ['landscape', 'portrait']) {
    const doc = template.layouts[orientation];
    if (!doc) continue;
    const isLandscape = orientation === 'landscape';
    const std = standardPhoto(isLandscape);
    const longP = longExifPhoto(isLandscape);
    const emptyP = noExifPhoto(isLandscape);

    // Check personal profile leakage
    for (const layer of doc.layers) {
      if (isProfileSource(layer.source) && layer.customValue.trim()) {
        errors.push(`${orientation} 图层「${layer.name}」包含未清理的个人署名值`);
      }
    }

    // Contrast audit on solid frames
    const ink = suggestWatermarkInk(doc, std, estimateLayerSize);
    if (ink) {
      const names = doc.layers
        .filter((l) => ink.targets.includes(l.id))
        .map((l) => l.name)
        .join('、');
      warnings.push(`${orientation} 留白对比度偏低：${names}（建议改用${ink.label}）`);
    }

    // Every sample has its own active fields, substitutions and layout.
    for (const [label, photo] of [['标准', std], ['长 EXIF', longP], ['无 EXIF', emptyP]]) {
      const resolved = resolveDocumentLayout(doc, photo, estimateLayerSize);
      const geometry = calculateGeometry(photo, resolved);
      for (const issue of layoutIssues(resolved, photo, estimateLayerSize)) {
        errors.push(`${orientation} ${label} ${issue.message}`);
      }
      for (const layer of resolved.layers) {
        if (!isVisible(layer, resolved.regions)) continue;
        const prefix = `${orientation} 图层「${layer.name}」在${label}样片下`;
        const content = resolveLayerContent(layer, photo);
        if (content.issues.length) {
          (photo === emptyP ? warnings : errors).push(prefix + content.issues.join('；'));
        }
        const size = estimateLayerSize(layer, content.text);
        if (size.overflowMessage) errors.push(prefix + size.overflowMessage);
        const width = layer.rotation ? size.height : size.width;
        const height = layer.rotation ? size.width : size.height;
        const { x, y } = layerPosition(layer, geometry);
        if (width && height && (x - width/2 < -8 || x + width/2 > geometry.width + 8 ||
            y - height/2 < -8 || y + height/2 > geometry.height + 8)) {
          warnings.push(prefix + '可能超出画布边界');
        }
      }
    }
  }

  return {
    id: template.id,
    name: template.name,
    category: effectiveTemplateCategory(template),
    file,
    errors,
    warnings,
    stats: {
      orientations: `${template.layouts.landscape ? '横' : ''}${template.layouts.portrait ? '竖' : ''}`,
      fonts: usedFonts,
      layerCount:
        (template.layouts.landscape?.layers.length ?? 0) +
        (template.layouts.portrait?.layers.length ?? 0),
    },
  };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function renderWireframeSvg(source, photo) {
  const doc = resolveDocumentLayout(source, photo, estimateLayerSize);
  const geom = calculateGeometry(photo, doc);
  const bg = doc.frame.type === 'blur' ? '#2c3138' : doc.frame.color;
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${geom.width.toFixed(1)} ${geom.height.toFixed(1)}">`,
    `<rect width="${geom.width.toFixed(1)}" height="${geom.height.toFixed(1)}" fill="${escapeHtml(bg)}"/>`,
    `<rect x="${geom.photo.x.toFixed(1)}" y="${geom.photo.y.toFixed(1)}" width="${geom.photo.width.toFixed(1)}" height="${geom.photo.height.toFixed(1)}" rx="${(doc.frame.radius * 2).toFixed(1)}" fill="#4b5a68"/>`,
  ];
  if ((doc.frame.photoBorderWidth ?? 0) > 0) {
    const bw = doc.frame.photoBorderWidth;
    parts.push(
      `<rect x="${(geom.photo.x + bw / 2).toFixed(1)}" y="${(geom.photo.y + bw / 2).toFixed(1)}" width="${(geom.photo.width - bw).toFixed(1)}" height="${(geom.photo.height - bw).toFixed(1)}" rx="${Math.max(0, doc.frame.radius * 2 - bw / 2).toFixed(1)}" fill="none" stroke="${escapeHtml(doc.frame.photoBorderColor || '#FFFFFF')}" stroke-width="${bw}"/>`,
    );
  }
  for (const layer of doc.layers) {
    if (!isVisible(layer, doc.regions)) continue;
    const pos = layerPosition(layer, geom);
    const content = resolveLayerContent(layer, photo);
    const size = estimateLayerSize(layer, content.text);
    if (size.width <= 0 || size.height <= 0) continue;
    if (layer.source === 'shape') {
      const s = layer.shapeOptions ?? { kind: 'line', width: 240, height: 2 };
      if (s.kind === 'dot') {
        parts.push(`<circle cx="${pos.x.toFixed(1)}" cy="${pos.y.toFixed(1)}" r="${size.width/2}" fill="${escapeHtml(layer.color)}" opacity="${layer.opacity}"/>`);
        continue;
      }
      const x = pos.x - size.width / 2;
      const y = pos.y - size.height / 2;
      parts.push(
        s.kind === 'frame'
          ? `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${size.width.toFixed(1)}" height="${size.height.toFixed(1)}" rx="${s.cornerRadius ?? 0}" fill="none" stroke="${escapeHtml(layer.color)}" stroke-width="${s.strokeWidth ?? 2}" opacity="${layer.opacity}" transform="rotate(${layer.rotation} ${pos.x.toFixed(1)} ${pos.y.toFixed(1)})"/>`
          : `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${size.width.toFixed(1)}" height="${size.height.toFixed(1)}" rx="${s.cornerRadius ?? 0}" fill="${escapeHtml(layer.color)}" opacity="${layer.opacity}" transform="rotate(${layer.rotation} ${pos.x.toFixed(1)} ${pos.y.toFixed(1)})"/>`,
      );
    } else if (layer.source === 'paletteStrip') {
      const p = layer.paletteOptions ?? { count: 5, swatchWidth: 44, swatchHeight: 16, gap: 8 };
      const palette = ['#2A363B', '#566E7A', '#8FA3AD', '#C4B49A', '#E6DEC8', '#3B4A52', '#9D8468', '#D9D2C5'];
      const sx0 = pos.x - size.width / 2;
      const sy0 = pos.y - size.height / 2;
      for (let i = 0; i < p.count; i++) {
        parts.push(
          `<rect x="${(sx0 + i * (p.swatchWidth + p.gap)).toFixed(1)}" y="${sy0.toFixed(1)}" width="${p.swatchWidth}" height="${p.swatchHeight}" rx="${p.cornerRadius ?? 2}" fill="${palette[i % palette.length]}" opacity="${layer.opacity}"/>`,
        );
      }
    } else if (!isNonTextSource(layer.source) && content.text.trim()) {
      const align = layer.textAlign ?? 'left';
      const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start';
      const x = pos.x + (align === 'center' ? 0 : align === 'right' ? 0.5 : -0.5) * size.width;
      const step = size.fontSize * (layer.lineHeight ?? 1);
      size.lines.forEach((line, index) => {
        const y = pos.y - size.height / 2 + (index + 0.5) * step;
        parts.push(
          `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" fill="${escapeHtml(layer.color)}" opacity="${layer.opacity}" font-size="${size.fontSize}" text-anchor="${anchor}" dominant-baseline="central" font-family="sans-serif" transform="rotate(${layer.rotation} ${pos.x.toFixed(1)} ${pos.y.toFixed(1)})">${escapeHtml(line)}</text>`,
        );
      });
    }
  }
  parts.push('</svg>');
  return parts.join('');
}

export function writeProofSheet(entries, results, outDir) {
  const dir = resolve(outDir);
  mkdirSync(dir, { recursive: true });
  const cards = entries.map(({ template }, index) => {
    const res = results[index];
    const lSvg = template.layouts.landscape ? renderWireframeSvg(template.layouts.landscape, standardPhoto(true)) : '<em>无横图</em>';
    const pSvg = template.layouts.portrait ? renderWireframeSvg(template.layouts.portrait, standardPhoto(false)) : '<em>无竖图</em>';
    const badge = res.errors.length
      ? `<span class="badge err">${res.errors.length} 错误</span>`
      : res.warnings.length
        ? `<span class="badge warn">${res.warnings.length} 警告</span>`
        : '<span class="badge ok">通过</span>';
    const notes = [...res.errors.map((e) => `<li class="err">${escapeHtml(e)}</li>`), ...res.warnings.map((w) => `<li class="warn">${escapeHtml(w)}</li>`)].join('');
    return `<article class="card"><header><strong>${escapeHtml(template.name)}</strong><span>${escapeHtml(categoryLabel(res.category ?? 'minimal'))}</span>${badge}</header><div class="pair"><div>${lSvg}</div><div>${pSvg}</div></div>${notes ? `<ul>${notes}</ul>` : ''}</article>`;
  });
  const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>映框模板审片表</title><style>body{margin:24px;background:#1b1b1b;color:#ededed;font:13px/1.5 system-ui,sans-serif}h1{font-size:18px;margin:0 0 16px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:16px}.card{background:#242424;border:1px solid #383838;border-radius:6px;padding:12px;display:grid;gap:10px}header{display:flex;align-items:center;gap:8px}header strong{flex:1}.pair{display:grid;grid-template-columns:1.2fr .8fr;gap:8px;align-items:center}.pair div{background:#141414;padding:6px;border-radius:4px;display:grid;place-items:center}.pair svg{width:100%;max-height:160px;height:auto}.badge{font-size:11px;padding:1px 6px;border-radius:3px}.badge.ok{background:#234430;color:#8ee0a8}.badge.warn{background:#47381f;color:#edc185}.badge.err{background:#4a2320;color:#ffaaa0}ul{margin:0;padding-left:18px;font-size:12px}li.warn{color:#edc185}li.err{color:#ffaaa0}</style><h1>映框模板批量审片表（共 ${entries.length} 个）</h1><div class="grid">${cards.join('')}</div></html>`;
  const target = resolve(dir, 'index.html');
  writeFileSync(target, html);
  return target;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      source: { type: 'string' },
      proof: { type: 'string' },
      strict: { type: 'boolean' },
      json: { type: 'boolean' },
    },
  });
  const source = resolve(root, values.source ?? 'templates/official.json');
  const entries = loadTemplatesForAudit(source);
  const results = entries.map(({ template, file }) => auditTemplate(template, file));
  const totalErrors = results.reduce((sum, item) => sum + item.errors.length, 0);
  const totalWarnings = results.reduce((sum, item) => sum + item.warnings.length, 0);

  let proofFile = null;
  if (values.proof) {
    proofFile = writeProofSheet(entries, results, resolve(root, values.proof));
  }

  if (values.json) {
    console.log(JSON.stringify({ source, total: results.length, errors: totalErrors, warnings: totalWarnings, proofFile, results }, null, 2));
  } else {
    console.log(`Audited ${results.length} template(s) from ${source}: ${totalErrors} error(s), ${totalWarnings} warning(s)`);
    for (const item of results) {
      if (!item.errors.length && !item.warnings.length) {
        console.log(`  ✓ ${item.name} (${item.id}) [${item.stats?.orientations}]`);
        continue;
      }
      console.log(`  ${item.errors.length ? '✗' : '!'} ${item.name} (${item.id})`);
      for (const err of item.errors) console.log(`      ERROR: ${err}`);
      for (const warn of item.warnings) console.log(`      WARN:  ${warn}`);
    }
    if (proofFile) console.log(`Proof sheet written to ${proofFile}`);
  }

  if (totalErrors > 0 || (values.strict && totalWarnings > 0)) {
    process.exitCode = 1;
  }
}
