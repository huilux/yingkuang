"""The same partitioning and final success guard that run on GitHub."""
import os
from pathlib import Path
from subprocess import run
import tempfile
import textwrap
import unittest

from webkit_suites import REGISTRY, matrix, select_checks

ROOT = Path(__file__).resolve().parents[1]


class WebKitTests(unittest.TestCase):
    def test_exact_partition_and_viewport(self):
        for suite, size in [('core', (1100, 720)), ('extended', (1440, 920))]:
            union = []
            for entry in matrix()['include']:
                if entry['suite'] != suite:
                    continue
                scripts, dims = select_checks(['--suite', suite, '--shard', entry['shard']])
                self.assertEqual(dims, size)
                self.assertTrue(scripts)
                self.assertEqual(scripts, [name for name in REGISTRY[suite] if name in scripts])
                union.extend(scripts)
            self.assertCountEqual(union, REGISTRY[suite])
        self.assertEqual(select_checks([]), select_checks(['--suite', 'all']))
        self.assertEqual(select_checks(['example.js'])[0], ['example.js'])

    def test_release_subset(self):
        scripts, size = select_checks(['--suite', 'release'])
        self.assertEqual(size, (1100, 720))
        self.assertEqual(len(set(scripts)), len(scripts))
        self.assertTrue(set(scripts) <= set(select_checks([])[0]))
        self.assertEqual(scripts[-1], 'theme-layout-regression.js')
        self.assertIn('button-alignment-regression.js', scripts)
        self.assertIn('project-loading-regression.js', scripts)

    def test_invalid_or_empty_shards_are_rejected(self):
        for arg in ['0/2', '3/2', '1/0', '1/5000', '1', '1/2z']:
            with self.assertRaises(ValueError):
                select_checks(['--suite', 'core', '--shard', arg])
        for args in [['--suite'], ['--suite', 'missing'], ['--shard', '1/2']]:
            with self.assertRaises(ValueError):
                select_checks(args)


class WorkflowTests(unittest.TestCase):
    def test_manual_desktop_runs_can_reuse_their_release_cache(self):
        action = (ROOT / '.github/actions/prepare-desktop/action.yml').read_text()
        self.assertIn("github.event_name == 'workflow_dispatch'", action)
        self.assertIn('save-if:', action)

    def test_native_validation_uses_the_packaging_profile(self):
        action = (ROOT / '.github/actions/prepare-desktop/action.yml').read_text()
        self.assertIn('cargo test --manifest-path src-tauri/Cargo.toml --lib --locked --release', action)
        self.assertIn('cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --locked -- -D warnings', action)

    def test_linux_packaging_installs_appstream_validator(self):
        action = (ROOT / '.github/actions/prepare-desktop/action.yml').read_text()
        self.assertIn('fonts-wqy-zenhei appstream', action)

    def test_real_gate_requires_success_or_verified_push(self):
        workflow = (ROOT / '.github/workflows/desktop.yml').read_text()
        section = workflow.split('- name: Require successful desktop checks', 1)[1]
        # Exercise the actual shell condition without granting the job checkout access.
        script = textwrap.dedent(section.split('run: |', 1)[1].split('\n      - name:', 1)[0].split('\n      #', 1)[0])
        full = dict(PLAN='success', NATIVE='success', WEBKIT='success', MODE='full',
                    TREE='a'*40, GITHUB_EVENT_NAME='pull_request')
        reuse = dict(full, GITHUB_EVENT_NAME='push', NATIVE='skipped', WEBKIT='skipped',
                     MODE='reuse', SOURCE_RUN='871')
        with tempfile.TemporaryDirectory() as tmp:
            def passed(env):
                result = run(['bash','-e','-c',script], capture_output=True,
                             env={**os.environ, 'GITHUB_STEP_SUMMARY': str(Path(tmp)/'result'), **env})
                return result.returncode == 0
            self.assertTrue(passed(full))
            self.assertTrue(passed(reuse))
            for field in ['PLAN','NATIVE','WEBKIT']:
                for state in ['failure','cancelled','skipped','']:
                    self.assertFalse(passed(dict(full, **{field: state})))
            for patch in [dict(GITHUB_EVENT_NAME='pull_request'), dict(SOURCE_RUN=''),
                          dict(NATIVE='failure'), dict(TREE='bad'), dict(MODE='unknown')]:
                self.assertFalse(passed({**reuse, **patch}))


if __name__ == '__main__':
    unittest.main()
