import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { catalogModule } from "./catalog-module.mjs";

test("the production catalog preserves every template, layer, property and ordering", async () => {
  const json = readFileSync(new URL("../src/data/builtin-templates.json", import.meta.url), "utf8");
  const module = await import("data:text/javascript;charset=utf-8," + encodeURIComponent(catalogModule(json)));
  assert.equal(JSON.stringify(module.default), JSON.stringify(JSON.parse(json)));
  const { landscape, portrait } = module.default.templates.find(t => t.id === "wm-001").layouts;
  assert.notEqual(landscape.regions.left, portrait.regions.left);
  const brand = doc => doc.layers.find(layer => layer.source === "brandMark").brandOptions;
  assert.notEqual(brand(landscape), brand(portrait));
});
