import assert from "node:assert/strict";
import test from "node:test";
import { actionFor, commandCatalog, findCommands } from "../src/workspace/commands.ts";
import { defaultUiPreferences, parseUiPreferences } from "../src/ui-preferences.ts";

test("old workspaces use standard bindings and saved keymaps never leak into documents", () => {
  const { keymap, ...before } = defaultUiPreferences();
  assert.equal(keymap, "standard");
  assert.equal(parseUiPreferences(JSON.stringify(before)).keymap, "standard");
  assert.equal(parseUiPreferences(JSON.stringify({ ...before, keymap: "vim" })).keymap, "vim");
  assert.throws(() => parseUiPreferences(JSON.stringify({ ...before, keymap: "custom" })));
});
test("each workspace action uses an explicit chord and command palette aliases prefer exact matches", () => {
  assert.equal(new Set(commandCatalog.map((row) => row[0])).size, commandCatalog.length);
  const key = (key, mode, mods = {}) => actionFor({ key, ...mods }, mode);
  for (const mode of ["standard", "vim"]) {
    assert.equal(key(".", mode), "locate");
    assert.equal(key("。", mode), "locate");
    assert.equal(key(".", mode, {ctrlKey: true}), undefined);
    assert.equal(key("e", mode, { metaKey: true }), "exportPhotos");
    assert.equal(key("k", mode, { ctrlKey: true }), "commands");
    assert.equal(key("s", mode, { ctrlKey: true, shiftKey: true }), "saveAs");
    assert.equal(key("C", mode, { metaKey: true, shiftKey: true }), "copyLayout");
    assert.equal(key("V", mode, { ctrlKey: true, shiftKey: true }), "pasteLayout");
    assert.equal(key("c", mode, { ctrlKey: true }), undefined);
    assert.equal(key("v", mode, { ctrlKey: true }), undefined);
    assert.equal(key("i", mode, { altKey: true }), undefined);
  }
  assert.equal(key("g", "standard"), "grid");
  assert.equal(key("g", "vim"), undefined);
  assert.equal(key("G", "vim", { shiftKey: true }), "last");
  assert.equal(key("b", "vim"), "grid");
  assert.equal(key("c", "vim"), "collage");
  assert.equal(key("i", "standard"), "info");
  assert.equal(key("i", "vim"), "edit");
  assert.equal(key("r", "vim", { ctrlKey: true }), "redo");
  assert.equal(key("u", "standard"), undefined);
  const entries = Object.fromEntries(commandCatalog.map(([id]) => [id, () => {}]));
  for (const [query, id] of [
    [":w", "save"],
    ["set", "settings"],
    ["水印图层", "layers"],
    ["定位当前照片", "locate"],
    ["胶片栏", "locate"],
    ["缩略图栏", "locate"],
    ["collage", "collage"],
    ["export", "exportPhotos"],
  ]) {
    assert.equal(findCommands(entries, query)[0][0], id);
  }
  assert.deepEqual(findCommands({ settings: () => {} }, "export"), []);
});
