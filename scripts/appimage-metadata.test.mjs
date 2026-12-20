import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";

const config = JSON.parse(readFileSync(new URL("../src-tauri/tauri.linux.conf.json", import.meta.url), "utf8"));
const appRun = new URL("./appimage/AppRun", import.meta.url);

test("Linux bundle declares AppStream metadata and an executable launcher", () => {
  const resources = config.bundle?.resources ?? {};
  const appimageFiles = config.bundle?.linux?.appimage?.files ?? {};
  assert.equal(appimageFiles["usr/share/metainfo/com.ming.yingkuang.appdata.xml"], "linux/com.ming.yingkuang.appdata.xml");
  assert.equal(appimageFiles["AppRun.wrapped"], "../scripts/appimage/AppRun");
  assert.ok(Object.keys(resources).some(path => path.endsWith("com.ming.yingkuang.appdata.xml")), "DEB bundle does not include AppStream metadata");
  assert.match(readFileSync(appRun, "utf8"), /^#!\/bin\/bash\r?\n/);
  if (process.platform === "linux") assert.equal(statSync(appRun).mode & 0o111, 0o111, "AppRun source is not executable");
  const xml = readFileSync(new URL("../src-tauri/linux/com.ming.yingkuang.appdata.xml", import.meta.url), "utf8");
  assert.match(xml, /<id>com\.ming\.yingkuang<\/id>/);
  assert.match(xml, /<project_license>MIT<\/project_license>/);
});

test("AppImage build normalizes generated wrapper permissions before final packing", () => {
  const build = readFileSync(new URL("./build-appimage.mjs", import.meta.url), "utf8");
  assert.match(build, /AppRun\.wrapped/);
  assert.match(build, /mksquashfs/);
  assert.match(build, /normalizeAppImage/);
  assert.match(build, /LDAI_NO_APPSTREAM/);
  assert.match(build, /UMASK: '0022'/);
  assert.match(build, /AppImage plugin checksum mismatch/);
  assert.match(build, /chmod a\+rx/);
});
