import test from 'node:test';
import assert from 'node:assert/strict';
import catalogSource from '../src/data/builtin-templates.json' with { type: 'json' };
import { builtInTemplates, createDefaultDocument, photoOrientation } from '../src/editor-model.ts';
import { builtInDefaultTemplateId, builtInTemplateChanges, isBuiltInModified, parseBuiltInCatalog, serializeBuiltInCatalog } from '../src/builtin-template-catalog.ts';
import {
  documentFromTemplate, findTemplateConflict, importTemplates,
  parseTemplateBackup, readTemplates, readTemplateLibrary, sanitizeTemplateForShare,
  serializeSingleTemplateExport, serializeTemplateBackup, serializeUserTemplates, templatesKey,
} from '../src/template-library.ts';
import {
  buildInspectorPreviewPhoto, effectiveTemplateCategory, filterAndSortTemplates, isValidTemplateTags,
  normalizeTemplateTags, recordRecentTemplate, templateUsedFonts, toggleFavoriteTemplate,
  defaultTemplatePreferences,
} from '../src/template-organization.ts';

const builtIns = builtInTemplates();
const custom = {
  ...structuredClone(builtIns[0]),
  id: 'custom-one', name: '我的相框', builtIn: false,
};

test('project JSON supplies built-in templates and the default editor layout', () => {
  assert.equal(parseBuiltInCatalog(catalogSource).defaultTemplateId, builtInDefaultTemplateId());
  assert.deepEqual(builtInTemplates(), catalogSource.templates);
  const defaultTemplate = builtIns.find((template) => template.id === catalogSource.defaultTemplateId);
  assert.deepEqual(createDefaultDocument(), defaultTemplate.layouts.landscape ?? defaultTemplate.layouts.portrait);
  const changedSource = structuredClone(catalogSource);
  changedSource.templates[0].layouts.landscape.frame.paddingX += 3;
  assert.equal(parseBuiltInCatalog(changedSource).templates[0].layouts.landscape.frame.paddingX, changedSource.templates[0].layouts.landscape.frame.paddingX);
  changedSource.defaultTemplateId = 'missing';
  assert.throws(() => parseBuiltInCatalog(changedSource), /默认模板/);
});

test('a full template backup explains why it cannot replace the published catalog', () => {
  const backup = JSON.parse(serializeTemplateBackup([...builtIns, custom], builtIns[0].id));
  assert.throws(() => parseBuiltInCatalog(backup), /模板备份.*模板发布工具/);
});

test('published catalog exports edited built-ins without local photo covers', () => {
  const edited = structuredClone(builtIns);
  edited[0].name = '新的出厂模板';
  edited[0].cover = 'data:image/png;base64,aGVsbG8=';
  edited[0].layouts.landscape.frame.paddingX += 4;
  const exported = parseBuiltInCatalog(JSON.parse(serializeBuiltInCatalog([...edited, custom], edited[0].id)));
  assert.equal(exported.templates.length, builtIns.length);
  assert.equal(exported.templates[0].name, '新的出厂模板');
  assert.equal(exported.templates[0].cover, builtIns[0].cover);
  assert.equal(exported.templates[0].layouts.landscape.frame.paddingX, edited[0].layouts.landscape.frame.paddingX);
  assert.equal(exported.templates[0].updatedAt, 0);
  assert.throws(() => serializeBuiltInCatalog(edited, custom.id), /内置模板/);
});

test('built-in differences identify changed values by orientation and layer without exposing image data', () => {
  const edited = structuredClone(builtIns[0]);
  edited.updatedAt = Date.now();
  assert.deepEqual(builtInTemplateChanges(edited), []);
  edited.name = '我的版本';
  edited.cover = 'data:image/png;base64,aGVsbG8=';
  edited.layouts.landscape.frame.paddingX += 2;
  edited.layouts.landscape.regions.top.enabled = true;
  edited.layouts.landscape.layers.reverse();
  edited.layouts.portrait.layers[0].fontSize += 4;
  edited.layouts.portrait.layers.push({ ...edited.layouts.portrait.layers[0], id: 'new-layer', name: '新图层' });
  const changes = builtInTemplateChanges(edited);
  assert.equal(isBuiltInModified(edited), true);
  assert.ok(changes.some((change) => change.group === '基本信息' && change.field === '模板名称' && change.localValue === '我的版本'));
  assert.ok(changes.some((change) => change.group === '横图 · 相框' && change.field === '左右留白' && change.builtInValue === String(builtIns[0].layouts.landscape.frame.paddingX) && change.localValue === String(edited.layouts.landscape.frame.paddingX)));
  assert.ok(changes.some((change) => change.group === '横图 · 顶部区域' && change.field === '启用' && change.localValue === '开启'));
  assert.ok(changes.some((change) => change.group === '横图 · 水印图层' && change.field === '图层顺序'));
  assert.ok(changes.some((change) => change.group.startsWith('竖图 · 水印「') && change.field === '字号'));
  assert.ok(changes.some((change) => change.group === '竖图 · 水印图层' && change.field === '「新图层」' && change.localValue === '已添加'));
  assert.ok(changes.some((change) => change.field === '预览封面' && change.localValue === '本机照片封面'));
  assert.equal(JSON.stringify(changes).includes('aGVsbG8='), false);

  edited.layouts.portrait = undefined;
  assert.ok(builtInTemplateChanges(edited).some((change) => change.group === '竖图布局' && change.localValue === '无'));
});

test('local storage preserves only changed built-ins and migrates untouched legacy snapshots', () => {
  const values = new Map();
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: (key) => values.get(key) ?? null };
  try {
    const edited = structuredClone(builtIns[0]);
    edited.name = '本机修改';
    edited.updatedAt = Date.now();
    const serialized = JSON.parse(serializeUserTemplates([edited, ...builtIns.slice(1), custom]));
    assert.deepEqual(serialized.overrides.map((template) => template.id), [edited.id]);
    assert.deepEqual(serialized.custom.map((template) => template.id), [custom.id]);
    values.set(templatesKey, JSON.stringify(serialized));
    assert.equal(readTemplates()[0].name, '本机修改');

    values.delete(templatesKey);
    const oldSnapshot = structuredClone(builtIns);
    oldSnapshot[1].name = '旧版本中的修改';
    oldSnapshot[1].updatedAt = Date.now();
    values.set('yingkuang-templates-v1', JSON.stringify([...oldSnapshot, custom]));
    const migrated = readTemplates();
    assert.deepEqual(migrated[0], builtIns[0]);
    assert.equal(migrated[1].name, '旧版本中的修改');
    assert.equal(migrated.at(-1).id, custom.id);
  } finally {
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
  }
});

test('backup round trip preserves layouts and selected default', () => {
  const backup = parseTemplateBackup(serializeTemplateBackup([...builtIns, custom], custom.id));
  assert.equal(backup.defaultTemplateId, custom.id);
  assert.deepEqual(backup.templates.at(-1)?.layouts, custom.layouts);
  assert.equal(backup.templates.length, builtIns.length + 1);
});

test('a local backup remains readable when the bundled catalog takes the total past 500', () => {
  const personal = Array.from({ length: 466 }, (_, i) => ({
    ...custom, id: `personal-${i}`, name: `个人模板 ${i}`, layouts: { landscape: custom.layouts.landscape },
  }));
  const templates = [...builtIns, ...personal];
  const source = serializeTemplateBackup(templates, personal.at(-1).id);
  const restored = parseTemplateBackup(source);
  assert.equal(restored.templates.length, templates.length);
  assert.equal(restored.defaultTemplateId, personal.at(-1).id);
  assert.throws(() => parseTemplateBackup(source, 500), /备份/);
});

test('malformed backup and unsupported watermark source are rejected', () => {
  assert.throws(() => parseTemplateBackup('{'), /JSON/);
  const backup = JSON.parse(serializeTemplateBackup([custom], custom.id));
  backup.templates[0].layouts.landscape.layers[0].source = 'exposureBias';
  assert.equal(parseTemplateBackup(JSON.stringify(backup)).templates[0].layouts.landscape.layers[0].source, 'exposureBias');
  backup.templates[0].layouts.landscape.layers[0].source = 'exif:BodySerialNumber';
  assert.equal(parseTemplateBackup(JSON.stringify(backup)).templates[0].layouts.landscape.layers[0].source, 'exif:BodySerialNumber');
  backup.templates[0].layouts.landscape.layers[0].source = 'unsupported';
  assert.throws(() => parseTemplateBackup(JSON.stringify(backup)), /字段/);
  backup.templates[0].layouts.landscape.layers[0].source = 'custom';
  backup.defaultTemplateId = 'missing';
  assert.throws(() => parseTemplateBackup(JSON.stringify(backup)), /默认模板/);
});

test('each conflict can be overwritten, copied, or skipped independently', () => {
  const changedBuiltIn = { ...structuredClone(builtIns[0]), description: '备份里的新描述' };
  const sameName = { ...structuredClone(custom), id: 'another-id', description: '同名模板的新内容' };
  const skipped = { ...structuredClone(builtIns[1]), description: '不导入的内容' };
  assert.equal(findTemplateConflict([...builtIns, custom], sameName)?.id, custom.id);
  const result = importTemplates([...builtIns, custom], [
    { template: changedBuiltIn, conflictId: builtIns[0].id, choice: 'overwrite' },
    { template: sameName, conflictId: custom.id, choice: 'copy' },
    { template: skipped, conflictId: builtIns[1].id, choice: 'skip' },
  ]);
  assert.equal(result.imported, 2);
  assert.equal(result.templates.length, builtIns.length + 2);
  assert.equal(result.templates[0].description, '备份里的新描述');
  assert.equal(result.templates[0].builtIn, true);
  assert.equal(result.templates[1].description, builtIns[1].description);
  assert.equal(result.idMap[skipped.id], skipped.id);
  assert.equal(result.idMap[sameName.id], result.templates.at(-1).id);
  assert.notEqual(result.templates.at(-1).id, custom.id);
  assert.equal(result.templates.at(-1).name, '我的相框 副本');
});

test('new photo receives a separate copy of the matching orientation layout', () => {
  const template = structuredClone(custom);
  template.layouts.portrait.frame.color = '#123456';
  const photo = { width: 800, height: 1200 };
  const document = documentFromTemplate(template, photo);
  assert.equal(document.frame.color, '#123456');
  document.frame.color = '#abcdef';
  assert.equal(template.layouts.portrait.frame.color, '#123456');
});

test('copying a maximum length name produces a unique restorable template', () => {
  const existing = { ...structuredClone(custom), name: '框'.repeat(120) };
  const result = importTemplates([existing], [{ template: existing, conflictId: existing.id, choice: 'copy' }]);
  const backup = serializeTemplateBackup(result.templates, existing.id);
  assert.doesNotThrow(() => parseTemplateBackup(backup));
  assert.ok(result.templates[1].name.length <= 120);
  assert.notEqual(result.templates[1].name, existing.name);
});

test('invalid templates cannot be silently written into the local library', () => {
  const invalid = { ...structuredClone(custom), name: 'x'.repeat(121) };
  assert.throws(() => serializeUserTemplates([invalid]), /名称|模板/);
});


test('unreadable library blocks automatic persistence instead of discarding records', () => {
  const previous = globalThis.localStorage;
  try {
    for (const raw of ['{broken', JSON.stringify({ version: 2, overrides: [], custom: [{ ...custom, name: 'x'.repeat(121) }] })]) {
      globalThis.localStorage = { getItem: key => key === templatesKey ? raw : null };
      const result = readTemplateLibrary();
      assert.equal(result.canPersist, false);
      assert.match(result.issue, /原始记录已保留/);
      assert.ok(result.templates.length >= builtIns.length);
    }
  } finally { if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous; }
});

test('misplaced or duplicate template records cannot be silently normalized away', () => {
  const previous = globalThis.localStorage;
  try {
    for (const saved of [
      { version: 2, overrides: [custom], custom: [] },
      { version: 2, overrides: [], custom: [builtIns[0]] },
      { version: 2, overrides: [], custom: [custom, custom] },
      { version: 2, overrides: [{ ...builtIns[0], id: 'unknown-builtin' }], custom: [] },
    ]) {
      globalThis.localStorage = { getItem: key => key === templatesKey ? JSON.stringify(saved) : null };
      const result = readTemplateLibrary();
      assert.equal(result.canPersist, false);
      assert.doesNotThrow(() => serializeUserTemplates(result.templates));
    }
    assert.throws(() => serializeUserTemplates([...builtIns, custom, custom]), /重复/);
  } finally { if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous; }
});

test('import rejects values that native export cannot render', () => {
  const changes = [
    document => { document.frame.paddingX = -1; },
    document => { document.frame.blur = 201; },
    document => { document.frame.color = '#fff'; },
    document => { document.regions.bottom.extra = 101; },
    document => { document.layers[0].fontSize = 0; },
    document => { document.layers[0].fontSize = 1001; },
    document => { document.layers[0].opacity = 2; },
    document => { document.layers[0].color = 'red'; },
    document => { document.layers.push(structuredClone(document.layers[0])); },
  ];
  for (const change of changes) {
    const template = structuredClone(custom);
    change(template.layouts.landscape);
    assert.throws(() => parseTemplateBackup(serializeTemplateBackup([template], template.id)), /字段|范围|重复/);
  }
});

test('supported native boundary values remain importable', () => {
  const template = structuredClone(custom);
  const document = template.layouts.landscape;
  Object.assign(document.frame, { blur: 200, brightness: 200, paddingX: 100, paddingY: 100, radius: 100, shadow: 100, color: '#ABCDEF' });
  document.regions.bottom.extra = 100;
  Object.assign(document.layers[0], { fontSize: 1000, opacity: 1, color: '#abcdef', x: -0.25, y: 1.25 });
  assert.doesNotThrow(() => parseTemplateBackup(serializeTemplateBackup([template], template.id)));
  document.layers[0].fontSize = 1; document.layers[0].opacity = 0;
  assert.doesNotThrow(() => parseTemplateBackup(serializeTemplateBackup([template], template.id)));
});

test('optional template category, tags, author and sourceId validate and survive backup round trips', () => {
  const tagged = {
    ...structuredClone(custom),
    category: 'editorial',
    tags: normalizeTemplateTags([' 极简 ', '白框', '极简', '展览']),
    author: '映框工作室',
    sourceId: 'cdn-main',
  };
  assert.deepEqual(tagged.tags, ['极简', '白框', '展览']);
  const parsed = parseTemplateBackup(serializeTemplateBackup([tagged], tagged.id));
  assert.equal(parsed.templates[0].category, 'editorial');
  assert.deepEqual(parsed.templates[0].tags, ['极简', '白框', '展览']);
  assert.equal(parsed.templates[0].author, '映框工作室');
  assert.equal(parsed.templates[0].sourceId, 'cdn-main');

  const badCategory = { ...structuredClone(tagged), category: 'unknown-style' };
  assert.throws(() => parseTemplateBackup(serializeTemplateBackup([badCategory], badCategory.id)), /字段/);
  const dupTags = { ...structuredClone(tagged), tags: ['白框', '白框'] };
  assert.equal(isValidTemplateTags(dupTags.tags), false);
  assert.throws(() => parseTemplateBackup(serializeTemplateBackup([dupTags], dupTags.id)), /字段/);
  const tooManyTags = { ...structuredClone(tagged), tags: Array.from({ length: 13 }, (_, i) => `t${i}`) };
  assert.throws(() => parseTemplateBackup(serializeTemplateBackup([tooManyTags], tooManyTags.id)), /字段/);
});

test('single template share export strips local photo covers and personal profile data', () => {
  const personal = structuredClone(custom);
  personal.cover = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  personal.category = 'minimal';
  personal.tags = ['白框', '签名'];
  personal.layouts.landscape.layers.push({
    ...personal.layouts.landscape.layers[0],
    id: 'profile-layer',
    name: '个人姓名',
    source: 'profileName',
    customValue: '我的真实姓名',
  });
  const sanitized = sanitizeTemplateForShare(personal);
  assert.equal(sanitized.cover, '/demo.jpg');
  assert.equal(sanitized.builtIn, false);
  assert.equal(sanitized.layouts.landscape.layers.at(-1).customValue, '');
  const exported = parseTemplateBackup(serializeSingleTemplateExport(personal));
  assert.equal(exported.templates.length, 1);
  assert.equal(exported.templates[0].cover, '/demo.jpg');
  assert.deepEqual(exported.templates[0].tags, ['白框', '签名']);
});

test('template organization infers categories, filters by scope/query/tags/fonts, and tracks favorites & recents', () => {
  const blurTemplate = builtIns.find((t) => t.id === 'blur-bottom');
  const whiteTemplate = builtIns.find((t) => t.id === 'solid-white');
  assert.equal(effectiveTemplateCategory(blurTemplate), 'blur');
  assert.equal(effectiveTemplateCategory(whiteTemplate), 'minimal');
  assert.ok(templateUsedFonts(blurTemplate).length > 0);

  const customDark = {
    ...structuredClone(custom),
    id: 'dark-gallery',
    name: '暗调展览框',
    description: '深灰背景，极简排版',
    tags: ['暗色', '展览'],
  };
  delete customDark.category;
  customDark.layouts.landscape.frame.type = 'solid';
  customDark.layouts.landscape.frame.color = '#181818';
  assert.equal(effectiveTemplateCategory(customDark), 'dark');

  let prefs = defaultTemplatePreferences();
  prefs = toggleFavoriteTemplate(prefs, customDark.id);
  prefs = recordRecentTemplate(prefs, whiteTemplate.id);
  prefs = recordRecentTemplate(prefs, blurTemplate.id);

  const list = [...builtIns, customDark];
  assert.deepEqual(
    filterAndSortTemplates(list, { scope: 'favorites', favorites: prefs.favorites }).map((t) => t.id),
    [customDark.id],
  );
  assert.deepEqual(
    filterAndSortTemplates(list, { scope: 'recent', recent: prefs.recent }).map((t) => t.id),
    [blurTemplate.id, whiteTemplate.id],
  );
  assert.deepEqual(
    filterAndSortTemplates(list, { query: '展览 暗色' }).map((t) => t.id),
    [customDark.id],
  );
  assert.deepEqual(
    filterAndSortTemplates(list, { category: 'dark' }).map((t) => t.id),
    [...builtIns.filter(t => t.category === 'dark').map(t => t.id), customDark.id],
  );
  assert.deepEqual(
    filterAndSortTemplates(list, { category: 'dark', scope: 'personal' }).map((t) => t.id),
    [customDark.id],
  );
});

test('template diff detects category and tag updates on built-in templates', () => {
  const edited = structuredClone(builtIns[0]);
  edited.category = 'editorial';
  edited.tags = ['模糊', '测试'];
  const changes = builtInTemplateChanges(edited);
  assert.ok(changes.some((c) => c.group === '基本信息' && c.field === '风格分类' && c.localValue === '杂志展览'));
  assert.ok(changes.some((c) => c.group === '基本信息' && c.field === '标签' && c.localValue === '模糊、测试'));
});

test('importTemplates strips sourceId so imported templates stay editable local copies', () => {
  const fromExternal = {
    ...structuredClone(custom),
    id: 'src_cdn__film-1',
    name: '外部胶片框',
    sourceId: 'cdn',
  };
  const imported = importTemplates(builtIns, [{ template: fromExternal, choice: 'copy' }], new Set([fromExternal.id]));
  const saved = imported.templates.find((item) => item.name === '外部胶片框');
  assert.ok(saved);
  assert.notEqual(saved.id, fromExternal.id);
  assert.equal(imported.idMap[fromExternal.id], saved.id);
  assert.equal(saved.sourceId, undefined);
  assert.equal(saved.builtIn, false);
});

test('buildInspectorPreviewPhoto returns a cached reference for repeat sample previews', () => {
  const first = buildInspectorPreviewPhoto('standard', 'landscape', undefined, builtIns[0]);
  const second = buildInspectorPreviewPhoto('standard', 'landscape', undefined, builtIns[1]);
  assert.ok(first);
  assert.strictEqual(first, second);
});

test('inspector matches the turned crop and never stretches a forced opposite preview', () => {
  const photo = {id: 'p', width: 6000, height: 4000, crop: {x: .1, y: .1, width: .8, height: .8, rotation: 90}};
  const before = structuredClone(photo);
  assert.equal(buildInspectorPreviewPhoto('current', 'portrait', photo, builtIns[0]), photo);
  const landscape = buildInspectorPreviewPhoto('current', 'landscape', photo, builtIns[0]);
  assert.equal(landscape.crop.rotation, 90);
  assert.equal(landscape.crop.x, .1);
  assert.ok(landscape.crop.width * 4000 > landscape.crop.height * 6000);
  assert.equal(landscape.width, photo.width);
  assert.equal(photoOrientation(buildInspectorPreviewPhoto('standard', 'auto', photo, builtIns[0])), 'portrait');
  assert.deepEqual(photo, before);
});

test('switching signatures with the same PNG trailer refreshes the inspector sample', () => {
  const sample = signatureDataUrl => buildInspectorPreviewPhoto('standard', 'auto',
    {width: 600, height: 400, profile: {name: 'A', copyright: '', signatureDataUrl}}, builtIns[0]);
  const first = sample('AAAA' + 'AAAAAElFTkSuQmCC');
  const second = sample('BBBB' + 'AAAAAElFTkSuQmCC');
  assert.notEqual(first.profile.signatureDataUrl, second.profile.signatureDataUrl);
  assert.equal(sample(undefined).profile.signatureDataUrl, undefined);
});

test('portrait standard and no-EXIF samples crop the demo bitmap without stretching it', async () => {
  const {bitmapCrop, cropPixels} = await import('../src/photo-crop.ts');
  for (const mode of ['standard','no-exif']) {
    const photo = buildInspectorPreviewPhoto(mode,'portrait',undefined,builtIns[0]);
    const source = bitmapCrop(photo,1920,1280);
    const target = cropPixels(photo);
    assert.ok(target.height > target.width);
    assert.ok(Math.abs(target.width/source.width - target.height/source.height)<1e-6);
    assert.ok(Math.abs((source.x + source.width/2) - 960) <= 1);
    assert.ok(source.width < 1920 && source.height === 1280);
  }
});
