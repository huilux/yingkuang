import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";

const config = JSON.parse(readFileSync(new URL("../src-tauri/tauri.linux.conf.json", import.meta.url), "utf8"));
const appRun = new URL("./appimage/AppRun", import.meta.url);

test("Linux bundle declares AppStream metadata and an executable launcher", () => {
  const resources = config.bundle?.resources ?? {};
  const appimageFiles = config.bundle?.linux?.appimage?.files ?? {};
  const source = Object.keys(appimageFiles).find(path => path.endsWith("yingkuang.appdata.xml"));
  assert.ok(source, "Linux AppImage does not include AppStream metadata");
  assert.match(appimageFiles[source], /usr\/share\/metainfo\/yingkuang\.appdata\.xml$/);
  assert.match(Object.values(appimageFiles).join("\n"), /^AppRun\.wrapped$/m);
  assert.ok(Object.keys(resources).some(path => path.endsWith("yingkuang.appdata.xml")), "DEB bundle does not include AppStream metadata");
  assert.match(readFileSync(appRun, "utf8"), /^#!\/bin\/bash\r?\n/);
  if (process.platform === "linux") assert.equal(statSync(appRun).mode & 0o111, 0o111, "AppRun source is not executable");
  const xml = readFileSync(new URL("../src-tauri/linux/yingkuang.appdata.xml", import.meta.url), "utf8");
  assert.match(xml, /<id>com\.ming\.yingkuang<\/id>/);
  assert.match(xml, /<project_license>MIT<\/project_license>/);
});
