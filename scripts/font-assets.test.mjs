import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const catalog = JSON.parse(readFileSync(new URL('../src/font-catalog.json', import.meta.url), 'utf8'));
const sources = JSON.parse(readFileSync(new URL('../public/fonts/sources.json', import.meta.url), 'utf8'));
const assets = new Map(sources.files.map(file => [file.file, file]));

test('only the selected offline families are bundled in preview, native export and notices', () => {
  assert.deepEqual(catalog.map(font => font.family), [
    'Cormorant Garamond', 'Allura', 'Long Cang', 'Sacramento', 'Cinzel', 'Space Mono',
    'Outfit', 'Antonio', 'Instrument Serif', 'Inter', 'JetBrains Mono', 'Noto Sans SC', 'Noto Serif SC', 'Roboto Condensed', 'Caveat',
  ]);
  const files = catalog.flatMap(font => font.files.map(file => file.path));
  const folders = [...new Set(files.map(file => file.split('/')[0]))].sort();
  assert.deepEqual(readdirSync(new URL('../public/fonts/', import.meta.url), { withFileTypes: true })
    .filter(entry => entry.isDirectory()).map(entry => entry.name).sort(), folders);
  const native = readFileSync(new URL('../src-tauri/src/fonts.rs', import.meta.url), 'utf8');
  assert.deepEqual([...native.matchAll(/include_bytes!\(\s*"\.\.\/\.\.\/public\/fonts\/([^\"]+)"\s*\)/g)].map(match => match[1]).sort(), [...files].sort());
  const config = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(config.bundle.resources).filter(path => path.startsWith('../public/fonts/')).sort(), folders.map(folder => `../public/fonts/${folder}/OFL.txt`));
  assert.deepEqual([...assets.keys()].sort(), [...files, ...folders.map(folder => `${folder}/OFL.txt`)].sort());
  const bytes = files.reduce((total, path) => total + readFileSync(new URL(`../public/fonts/${path}`, import.meta.url)).length, 0);
  assert.ok(bytes <= 18 * 1024 * 1024, `Offline fonts exceed the 18 MiB budget: ${bytes}`);
});

test('official templates only reference installed fonts and generic families', () => {
  const allowed = new Set([...catalog.map(font => font.family), 'monospace', 'sans-serif', 'serif']);
  for (const path of ['templates/official.json','src/data/builtin-templates.json']) {
    const data=JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8'));
    for (const template of data.templates) for (const layout of Object.values(template.layouts)) {
      for (const layer of layout.layers) for (const family of layer.fontFamily.split(',')) {
        assert.ok(allowed.has(family.trim()), template.id+' / '+layer.id+' uses '+family);
      }
    }
  }
});

test('offline fonts ship verified files and redistributable licenses at a pinned source revision', () => {
  assert.match(sources.revision, /^[0-9a-f]{40}$/);
  for (const font of catalog) for (const file of font.files) {
    for (const path of [file.path, `${file.path.split('/')[0]}/OFL.txt`]) {
      const asset = assets.get(path);
      assert.ok(asset, `Missing provenance for ${path}`);
      assert.ok(asset.source.startsWith(`https://raw.githubusercontent.com/google/fonts/${sources.revision}/ofl/`));
      const bytes = readFileSync(new URL(`../public/fonts/${path}`, import.meta.url));
      assert.equal(createHash('sha256').update(bytes).digest('hex'), asset.sha256, `${path} changed`);
      if (path.endsWith('.ttf')) assert.ok(bytes.length > 1000 && bytes.length <= 32 * 1024 * 1024);
      else assert.match(bytes.toString(), /SIL OPEN FONT LICENSE/i);
    }
  }
});

test('both Chinese subsets pin the originals, keep OFL notices and exclude full TTFs from the bundle', () => {
  const recipe = readFileSync(new URL('subset-chinese-fonts.py',import.meta.url),'utf8');
  for (const kind of ['Sans','Serif']) {
    const family = catalog.find(item => item.family === 'Noto '+kind+' SC');
    const file = family.files[0];
    const asset = assets.get(file.path);
    const folder = file.path.split('/')[0];
    assert.equal(asset.internalFamily, 'Yingkuang '+kind+' SC');
    assert.equal(asset.hanCount,7061);
    assert.match(asset.upstreamSha256, /^[0-9a-f]{64}$/);
    assert.notEqual(asset.sha256,asset.upstreamSha256);
    assert.ok(recipe.includes(asset.upstreamSha256));
    assert.equal(asset.build,'scripts/subset-chinese-fonts.py');
    assert.match(family.label,/精简/);
    assert.deepEqual(readdirSync(new URL('../public/fonts/'+folder+'/',import.meta.url)).sort(),
      ['OFL.txt',file.path.split('/')[1]].sort());
    const bytes = readFileSync(new URL('../public/fonts/'+file.path,import.meta.url));
    const encodedName = Buffer.from(asset.internalFamily,'utf16le').swap16();
    assert.ok(bytes.includes(encodedName));
    assert.ok(bytes.length < 6*1024*1024);
  }
});

test("the pinned Inter text face preserves its license and only varies weight",()=>{
  const face=catalog.find(item=>item.family==='Inter').files[0];
  const asset=assets.get(face.path);
  const bytes=readFileSync(new URL('../public/fonts/'+face.path,import.meta.url));
  assert.equal(asset.opticalSize,14);
  assert.equal(asset.build,'scripts/prepare-inter.py');
  assert.ok(readFileSync(new URL('./prepare-inter.py',import.meta.url),'utf8').includes(asset.upstreamSha256));
  assert.notEqual(asset.sha256,asset.upstreamSha256);
  assert.ok(bytes.includes(Buffer.from(asset.internalFamily,'utf16le').swap16()));
  const dir=Array.from({length:bytes.readUInt16BE(4)},(_,i)=>12+16*i);
  const entry=dir.find(i=>bytes.toString('ascii',i,i+4)==='fvar');
  const fvar=bytes.readUInt32BE(entry+8);
  const offset=fvar+bytes.readUInt16BE(fvar+4);
  assert.equal(bytes.readUInt16BE(fvar+8),1);
  assert.equal(bytes.toString('ascii',offset,offset+4),'wght');
  assert.deepEqual(readdirSync(new URL("../public/fonts/inter/",import.meta.url)).sort(),["OFL.txt",face.path.split('/')[1]].sort());
});
