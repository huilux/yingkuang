import { createHash } from 'node:crypto';
import { chmod, cp, mkdir, readFile, readdir, readFile as readBytes, rename, rm, stat, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

// Tauri 2.11.5 downloads this plugin separately from the CLI. Pin its source
// and keep our fix in the project cache, independent of global cached plugins.
const revision = 'dda522bce37387f1b853d9095713bfaa924c8423';
const upstreamHash = '7804c9eef13e59bf2783aad9882ef9db8f3f3f9e8d631874b1d348d550a3693f';
const patchedHash = '95eeb15c2eb3e595c102ec8284b017b2a369ac0afddf1c8475fab04c069a0aa9';
const root = fileURLToPath(new URL('../', import.meta.url));
const hash = source => createHash('sha256').update(source).digest('hex');

const appimagePluginUrl = 'https://github.com/linuxdeploy/linuxdeploy-plugin-appimage/releases/download/continuous/linuxdeploy-plugin-appimage-x86_64.AppImage';
const appimagePluginHash = '31e9f25d8f6169cd27cf443facf36232f95a47dd890b007adcda375cacc1b098';

async function prepareAppImagePlugin(targetDirectory) {
  const plugin = join(targetDirectory, '.tauri/linuxdeploy-plugin-appimage-x86_64.AppImage');
  const real = `${plugin}.real`;
  let original;
  try { original = await readFile(real); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (!original || createHash('sha256').update(original).digest('hex') !== appimagePluginHash) {
    const response = await fetch(appimagePluginUrl, { signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error(`AppImage plugin download failed: HTTP ${response.status}`);
    original = Buffer.from(await response.arrayBuffer());
    if (createHash('sha256').update(original).digest('hex') !== appimagePluginHash) throw new Error('AppImage plugin checksum mismatch');
    await mkdir(dirname(real), { recursive: true });
    await writeFile(real, original, { mode: 0o755 });
  }
  const wrapper = `#!/bin/sh\nset -eu\nappdir=\nprevious=\nfor argument in "$@"; do\n  if [ "$previous" = "--appdir" ]; then appdir="$argument"; fi\n  previous="$argument"\ndone\nif [ -n "$appdir" ] && [ -f "$appdir/AppRun.wrapped" ]; then chmod a+rx "$appdir/AppRun.wrapped"; fi\nexec "$(dirname "$0")/$(basename "$0").real" "$@"\n`;
  await writeFile(plugin, wrapper, { mode: 0o755 });
}

async function normalizeAppImage(appDir, packagePath) {
  const appRun = join(appDir, 'AppRun');
  const wrapped = join(appDir, 'AppRun.wrapped');
  await rm(appRun, { force: true });
  await rm(wrapped, { force: true });
  await cp(join(root, 'scripts/appimage/AppRun'), appRun);
  await chmod(appRun, 0o755);
  const metadata = join(appDir, 'usr/share/metainfo/com.ming.yingkuang.appdata.xml');
  await mkdir(dirname(metadata), { recursive: true });
  await cp(join(root, 'src-tauri/linux/com.ming.yingkuang.appdata.xml'), metadata);
  // Tauri resources can also land below the application resource prefix. Keep
  // the AppStream file at the canonical AppDir location only.
  await rm(join(appDir, 'usr/lib/yingkuang/usr/share/metainfo/com.ming.yingkuang.appdata.xml'), { force: true });

  async function normalize(path) {
    const info = await stat(path);
    if (info.isDirectory()) {
      await chmod(path, 0o755);
      for (const name of await readdir(path)) await normalize(join(path, name));
    } else {
      await chmod(path, info.mode | 0o444);
    }
  }
  await normalize(appDir);

  const offset = Number(spawnSync(packagePath, ['--appimage-offset'], { encoding: 'utf8' }).stdout.trim());
  if (!Number.isSafeInteger(offset) || offset <= 0) throw new Error('Could not read the AppImage runtime offset');
  const original = await readBytes(packagePath);
  const runtime = original.subarray(0, offset);
  const tempDir = join(dirname(packagePath), `.normalized-${process.pid}`);
  await mkdir(tempDir, { recursive: true });
  const squashfs = join(tempDir, 'payload.squashfs');
  const result = spawnSync('mksquashfs', [appDir, squashfs, '-root-owned', '-noappend', '-comp', 'zstd', '-Xcompression-level', '19', '-no-progress', '-processors', '2'], { stdio: 'inherit' });
  if (result.status !== 0) throw new Error('Could not repack the normalized AppImage payload');
  const payload = await readBytes(squashfs);
  const normalized = join(tempDir, 'normalized.AppImage');
  await writeFile(normalized, Buffer.concat([runtime, payload]));
  await chmod(normalized, 0o755);
  await rename(normalized, packagePath);
  await rm(tempDir, { recursive: true, force: true });
}

if (process.platform !== 'linux') throw new Error('AppImage builds require Linux');
const bundleOnly = process.argv.length === 3 && process.argv[2] === '--bundle-only';
if (process.argv.length > 2 && !bundleOnly) throw new Error('Expected no arguments, or --bundle-only after tauri build');
const metadata = spawnSync('cargo', ['metadata', '--no-deps', '--format-version', '1'], {
  cwd: join(root, 'src-tauri'), encoding: 'utf8',
});
if (metadata.error) throw metadata.error;
if (metadata.status !== 0) throw new Error(`Cannot locate Cargo target directory: ${metadata.stderr}`);
const targetDirectory = JSON.parse(metadata.stdout).target_directory;
const plugin = join(targetDirectory, '.tauri', 'linuxdeploy-plugin-gtk.sh');

let cached;
try { cached = await readFile(plugin, 'utf8'); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
if (!cached || hash(cached) !== patchedHash) {
  console.log(`Preparing GTK packaging plugin at ${revision}`);
  const response = await fetch(`https://raw.githubusercontent.com/tauri-apps/linuxdeploy-plugin-gtk/${revision}/linuxdeploy-plugin-gtk.sh`, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`GTK plugin download failed: HTTP ${response.status}`);
  const source = await response.text();
  if (hash(source) !== upstreamHash) throw new Error('GTK plugin checksum mismatch; refusing to execute it');
  // pkg-config supplies the exact library directory. Recursive discovery also
  // collects private VMware libraries and debug symbols under /usr/lib.
  const before = 'find "$directory" \\( -type l -o -type f \\) -name "$library" -print0';
  if (source.split(before).length !== 2) throw new Error('GTK plugin changed; review the library scan fix');
  const patched = source.replace(before, before.replace('find "$directory"', 'find "$directory" -maxdepth 1'));
  if (hash(patched) !== patchedHash) throw new Error('Patched GTK plugin checksum mismatch');
  await mkdir(dirname(plugin), { recursive: true });
  await writeFile(plugin, patched, { mode: 0o770 });
}
await chmod(plugin, 0o770);
await prepareAppImagePlugin(targetDirectory);

// Cargo already strips the application. linuxdeploy's older strip cannot read
// modern Arch RELR sections in system libraries; leave those libraries intact.
const result = spawnSync(process.execPath, ['scripts/tauri.mjs', bundleOnly ? 'bundle' : 'build', '--bundles', 'appimage', '--verbose', '--config', JSON.stringify({ bundle: { useLocalToolsDir: true } })], {
  cwd: root, stdio: 'inherit', env: { ...process.env, NO_STRIP: '1', UMASK: '0022', LDAI_NO_APPSTREAM: '1' },
});
if (result.error) throw result.error;
if ((result.status ?? 1) === 0) {
  const bundleDir = join(root, 'src-tauri/target/release/bundle/appimage');
  const appDir = join(bundleDir, 'yingkuang.AppDir');
  const packages = (await readdir(bundleDir)).filter(name => name.endsWith('.AppImage'));
  if (packages.length !== 1) throw new Error(`Expected one AppImage after bundling, found ${packages.join(', ')}`);
  const packagePath = join(bundleDir, packages[0]);
  await normalizeAppImage(appDir, packagePath);
}
process.exitCode = result.status ?? 1;
