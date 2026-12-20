import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"));
const packages = lock.packages;
const version = name => packages[`node_modules/${name}`]?.version;
const atLeast = (actual, expected) => {
  assert.ok(actual, `Missing locked package ${expected}`);
  const left = actual.split(".").map(Number), right = expected.split(".").map(Number);
  return left[0] > right[0] || left[0] === right[0] && (left[1] > right[1] || left[1] === right[1] && left[2] >= right[2]);
};

test("locked build tooling avoids known Vite and source-map-js advisories", () => {
  assert.ok(atLeast(version("vite"), "8.3.7"), `Vite ${version("vite")} is below the patched release`);
  assert.ok(atLeast(version("source-map-js"), "1.2.2"), `source-map-js ${version("source-map-js")} is below the patched release`);
});
