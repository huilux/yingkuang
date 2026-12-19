import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolveFontFamily, renderingFamilies } from "../src/font-families.ts";
import {
  parseTemplateBackup,
  readTemplateLibrary,
  serializeTemplateBackup,
  serializeUserTemplates,
  templatesKey,
} from "../src/template-library.ts";
import { parsePhotoProject } from "../src/project-files.ts";
import { parseSession } from "../src/session-storage.ts";
import {
  parseOfficialCatalog,
  parseTemplateIndex,
  unpackOfficialTemplates,
} from "../src/official-templates.ts";
import { bundledCatalog } from "../src/builtin-template-catalog.ts";

const archive = JSON.parse(
  readFileSync(
    new URL("../template-feed/releases/2026.12.17/official-templates.json", import.meta.url),
    "utf8",
  ),
);
const old = JSON.parse(archive.catalog);
const prior = old.templates.find((t) => t.id === "wm-009");
const saved = structuredClone(prior.layouts.landscape);
const find = (doc, id) => doc.layers.find((l) => l.id === id);
const current = bundledCatalog();

test("a previously signed package is readable without altering its signed bytes or relaxing validation of new packages", () => {
  const raw = JSON.stringify(archive);
  const { catalog } = unpackOfficialTemplates(archive);
  assert.equal(JSON.stringify(archive), raw);
  assert.match(
    find(catalog.templates.find((t) => t.id === prior.id).layouts.landscape, "shutter").fontFamily,
    /^Inter,/,
  );
  assert.throws(() => parseOfficialCatalog(archive.catalog), /字体/);
  const latest = JSON.parse(archive.index);
  latest.revision = current.revision;
  assert.throws(() => parseTemplateIndex(JSON.stringify(latest), current.revision), /索引/);
  const invalid = JSON.parse(archive.index);
  invalid.fonts.push("YingkuangFontPrivate");
  assert.throws(() => parseTemplateIndex(JSON.stringify(invalid), current.revision), /索引/);
});

test("old session, project, backup and default personal template use installed fonts while preserving edits", () => {
  const path = "example.png";
  const doc = structuredClone(saved);
  const before = find(doc, "shutter");
  before.fontSize = 28;
  const session = { paths: [path], documentsByPath: { [path]: doc } };
  const project = { format: "yingkuang-project", version: 1, id: "saved", name: "test", savedAt: 0, session };
  const copy = { ...prior, id: "personal", builtIn: false, layouts: { landscape: doc } };
  const backup = parseTemplateBackup(serializeTemplateBackup([copy], copy.id));
  const prev = globalThis.localStorage;
  const json = serializeUserTemplates([...old.templates, copy], old, {}, copy.id);
  try {
    globalThis.localStorage = { getItem: (key) => (key === templatesKey ? json : null) };
    const library = readTemplateLibrary();
    assert.ok(library.canPersist);
    assert.equal(library.catalog.revision, current.revision);
    const local = library.templates.find((t) => t.id === copy.id);
    for (const restored of [
      parseSession(JSON.stringify(session)).documentsByPath[path],
      parsePhotoProject(JSON.stringify(project)).session.documentsByPath[path],
      backup.templates[0].layouts.landscape,
      local.layouts.landscape,
    ]) {
      const layer = find(restored, "shutter");
      assert.equal(layer.fontFamily, "Inter, Noto Sans SC, sans-serif");
      assert.deepEqual({ ...layer, fontFamily: before.fontFamily }, before);
    }
  } finally {
    if (prev === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prev;
  }
});

test("only installed typefaces can win, with generic category fallback and explicit missing custom fonts", () => {
  for (const type of ["Inter", "Outfit", "JetBrains Mono", "Space Mono", "Antonio", "Roboto Condensed"]) {
    assert.equal(renderingFamilies(type)[1], "Noto Sans SC");
  }
  for (const type of ["Instrument Serif", "Cinzel", "Cormorant Garamond"]) {
    assert.equal(renderingFamilies(type)[1], "Noto Serif SC");
  }
  assert.equal(renderingFamilies("Allura")[1], "Long Cang");
  assert.equal(renderingFamilies("Caveat")[1], "Long Cang");
  assert.equal(renderingFamilies("Old face, serif")[0], "Cormorant Garamond");
  assert.equal(renderingFamilies("Unavailable, monospace")[0], "Space Mono");
  const missing = "YingkuangFont" + "a".repeat(64);
  assert.equal(resolveFontFamily(missing), missing);
  assert.equal(renderingFamilies(missing)[0], missing);
});
