"""Guard source identity and ELF transformations, beyond matching build IDs."""
import hashlib
import io
import importlib.util
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


def module(name, filename):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).parent / 'appimage' / filename)
    value = importlib.util.module_from_spec(spec); spec.loader.exec_module(value)
    return value


finalize = module('appimage_finalize', 'finalize.py')
sources = module('ubuntu_sources', 'ubuntu-sources.py')
runtime = module('runtime_sources', 'runtime-sources.py')
renderer = module('renderer_observer', 'renderer.py')


class DeliveryTests(unittest.TestCase):
    def test_apt_timeout_uses_only_exact_verified_launchpad_files(self):
        def timeout(command, *, cwd, **kwargs):
            self.assertIn('sample=1:2', command)
            (cwd / 'partial.dsc').write_bytes(b'truncated')
            raise subprocess.TimeoutExpired(command, kwargs['timeout'])

        body = b'original'
        descriptor = ('Source: sample\nVersion: 1:2\nChecksums-Sha256:\n '
                      f'{hashlib.sha256(body).hexdigest()} {len(body)} archive.tar.gz\n').encode()
        publication = {'entries': [{'self_link': 'https://example.invalid/source'}]}
        urls = ['https://example.invalid/sample.dsc', 'https://example.invalid/archive.tar.gz']
        with tempfile.TemporaryDirectory() as tmp, patch.object(subprocess, 'run', side_effect=timeout), \
                patch.object(sources, 'get_json', side_effect=[publication, urls]), \
                patch.object(sources.urllib.request, 'urlopen', side_effect=[io.BytesIO(descriptor), io.BytesIO(body)]):
            record = sources.download_source(Path(tmp), ('sample', '1:2'))
            self.assertIn('Launchpad', record['method'])
            self.assertEqual(set(record['sha256']), {'sample.dsc', 'archive.tar.gz'})
            self.assertFalse(list(Path(tmp).rglob('partial.dsc')))

    def test_bad_apt_checksum_does_not_trigger_fallback(self):
        def corrupt(command, *, cwd, **kwargs):
            (cwd / 'sample.dsc').write_text('Source: sample\nVersion: 1\nChecksums-Sha256:\n '
                                            + '0' * 64 + ' 3 archive.tar.gz\n')
            (cwd / 'archive.tar.gz').write_bytes(b'bad')

        with tempfile.TemporaryDirectory() as tmp, patch.object(subprocess, 'run', side_effect=corrupt), \
                patch.object(sources, 'get_json') as fallback:
            with self.assertRaisesRegex(ValueError, 'checksum mismatch'):
                sources.download_source(Path(tmp), ('sample', '1'))
            fallback.assert_not_called()

    @unittest.skipUnless(shutil.which('cc') and shutil.which('patchelf'), 'Requires ELF tools')
    def test_rpath_change_allowed_but_changed_code_with_same_build_id_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / 'source.c'; original = root / 'original'; payload = root / 'payload'
            source.write_text('int main(void) { return 0; }\n')
            subprocess.run(['cc', str(source), '-o', str(original)], check=True)
            shutil.copy2(original, payload)
            subprocess.run(['patchelf', '--set-rpath', '$ORIGIN', str(payload)], check=True)
            finalize.verify_elf(payload, original)
            sections = finalize.elf_sections(payload.read_bytes())
            data = payload.read_bytes()
            code = sections['.text']; offset = data.index(code)
            modified = bytearray(data); modified[offset] ^= 1
            payload.write_bytes(modified)
            self.assertEqual(finalize.audit.build_id(payload), finalize.audit.build_id(original))
            with self.assertRaisesRegex(ValueError, 'code/data transformation'):
                finalize.verify_elf(payload, original)

    def test_source_built_fuse_headers_do_not_require_an_apk_owner(self):
        self.assertIn('libfuse 3.15.0', runtime.pinned_origin('/usr/include/fuse3/fuse.h'))
        self.assertIn('squashfuse 0.5.2', runtime.pinned_origin('/usr/local/include/squashfuse/squashfuse.h'))
        self.assertIsNone(runtime.pinned_origin('/usr/include/stdlib.h'))
        self.assertIsNone(runtime.pinned_origin('/usr/local/lib/unrelated.a'))

    def test_abuild_cache_links_are_removed_while_real_recipe_and_sources_remain(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); recipe = root / 'recipe'; recipe.mkdir()
            original = recipe / 'fix.patch'; original.write_text('original patch')
            (recipe / 'src').mkdir(); link = recipe / 'src/fix.patch'; link.symlink_to(original)
            runtime.remove_transient_links(recipe)
            self.assertFalse(link.is_symlink())
            self.assertEqual(original.read_text(), 'original patch')

    def test_launcher_runs_patched_webkit_helpers_from_outside_the_appdir(self):
        with tempfile.TemporaryDirectory() as directory:
            appdir = Path(directory) / 'application'; (appdir / 'usr/bin').mkdir(parents=True)
            helper = appdir / 'usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/WebKitNetworkProcess'
            helper.parent.mkdir(parents=True); helper.write_text('#!/bin/sh\nexit 0\n'); helper.chmod(0o755)
            app = appdir / 'usr/bin/yingkuang'
            app.write_text('#!/bin/sh\nexec ././/lib/x86_64-linux-gnu/webkit2gtk-4.1/WebKitNetworkProcess\n'); app.chmod(0o755)
            launcher = appdir / 'AppRun'
            shutil.copy2(Path(__file__).parent / 'appimage/AppRun', launcher); launcher.chmod(0o755)
            result = subprocess.run([str(launcher)], cwd=directory, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)

    def test_launcher_selects_native_backend_and_preserves_user_override(self):
        import os
        with tempfile.TemporaryDirectory() as directory:
            appdir = Path(directory) / 'application'; (appdir / 'usr/bin').mkdir(parents=True)
            app = appdir / 'usr/bin/yingkuang'
            app.write_text('#!/bin/sh\nprintf "%s" "$GDK_BACKEND"\n'); app.chmod(0o755)
            launcher = appdir / 'AppRun'
            shutil.copy2(Path(__file__).parent / 'appimage/AppRun', launcher); launcher.chmod(0o755)
            for extra, expected in [({'XDG_SESSION_TYPE':'x11'}, 'x11'), ({'XDG_SESSION_TYPE':'wayland','WAYLAND_DISPLAY':'test'}, 'wayland,x11'), ({'XDG_SESSION_TYPE':'wayland'}, 'wayland,x11'), ({'XDG_SESSION_TYPE':'wayland','GDK_BACKEND':'x11'}, 'x11')]:
                env = {k:v for k,v in os.environ.items() if k not in ['GDK_BACKEND','WAYLAND_DISPLAY','XDG_SESSION_TYPE']}
                env.update(extra, GTK_THEME='Adwaita')
                result = subprocess.run([str(launcher)], cwd=directory, capture_output=True, text=True, env=env)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(result.stdout, expected)

    def test_renderer_observation_uses_parent_identity_not_appimage_in_argv(self):
        with tempfile.TemporaryDirectory() as directory:
            proc = Path(directory)
            for pid, name, parent in [(100, 'yingkuang', 1), (110, 'bwrap', 100), (120, 'WebKitWebProces', 110), (130, 'WebKitWebProces', 1)]:
                entry = proc / str(pid); entry.mkdir()
                (entry / 'status').write_text(f'Name:\t{name}\nPPid:\t{parent}\n')
                (entry / 'cmdline').write_bytes(name.encode() + b'\0')
            self.assertEqual(renderer.renderer_children(100, proc), [120])
            (proc / '110/status').write_text('Name:\tbwrap\nPPid:\t120\n')
            self.assertEqual(renderer.renderer_children(100, proc), [])

    def test_graphics_policy_removes_only_the_driver_facing_wayland_client(self):
        with tempfile.TemporaryDirectory() as directory:
            appdir = Path(directory); library = appdir / 'usr/lib'; library.mkdir(parents=True)
            for name in ['libwayland-client.so.0', 'libwayland-cursor.so.0', 'libwayland-egl.so.1', 'libwayland-client.so.notes']:
                (library / name).write_bytes(b'library fixture')
            removed = finalize.remove_host_graphics_libraries(appdir)
            self.assertEqual([p['path'] for p in removed], ['usr/lib/libwayland-client.so.0'])
            self.assertFalse((library / 'libwayland-client.so.0').exists())
            self.assertTrue((library / 'libwayland-cursor.so.0').exists())
            self.assertTrue((library / 'libwayland-egl.so.1').exists())
            self.assertTrue((library / 'libwayland-client.so.notes').exists())

    def test_appimage_supervisor_cleanup_stops_its_test_owned_children(self):
        script = 'import subprocess,sys,time; child=subprocess.Popen([sys.executable,"-c","import time; time.sleep(60)"]); print(child.pid,flush=True); time.sleep(60)'
        process = subprocess.Popen([sys.executable, '-c', script], stdout=subprocess.PIPE, text=True, start_new_session=True)
        try:
            child = int(process.stdout.readline())
            renderer.stop_process_group(process)
            status = Path('/proc') / str(child) / 'stat'
            if status.exists(): self.assertEqual(status.read_text().rsplit(')', 1)[1].split()[0], 'Z')
        finally:
            if process.poll() is None: renderer.stop_process_group(process)
            process.stdout.close()

    def test_source_descriptor_identity_and_every_original_archive_checked(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            archive = root / 'sample.orig.tar.xz'; archive.write_bytes(b'original source')
            descriptor = root / 'sample.dsc'
            descriptor.write_text(f'Source: sample\nVersion: 1:2.0-1ubuntu1\nChecksums-Sha256:\n {hashlib.sha256(archive.read_bytes()).hexdigest()} {archive.stat().st_size} {archive.name}\n')
            self.assertEqual(len(sources.verify_source(root, 'sample', '1:2.0-1ubuntu1')), 2)
            with self.assertRaisesRegex(ValueError, 'identity'):
                sources.verify_source(root, 'sample', '2.0')
            archive.write_bytes(b'different source')
            with self.assertRaisesRegex(ValueError, 'checksum mismatch'):
                sources.verify_source(root, 'sample', '1:2.0-1ubuntu1')


if __name__ == '__main__':
    unittest.main()
