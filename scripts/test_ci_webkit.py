"""Regression tests for the bounded WebKit parity report transport."""
import json
import os
import signal
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from parity_process import run_process_group
from webkit_runner_config import timeout_seconds
from webkit_report import compact_report, write_report


class WebKitReportTests(unittest.TestCase):
    def test_large_report_is_saved_and_stdout_payload_is_small(self):
        report = {
            "ok": True,
            "reports": [{"name": "template-ink-parity.js", "durationMs": 123}],
            "large": "x" * 200_000,
        }
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "report.json"
            payload = write_report(report, path)
            self.assertEqual(json.loads(path.read_text()), report)
            self.assertEqual(payload, compact_report(report))
            self.assertLess(len(json.dumps(payload)), 1_000)
            self.assertNotIn("large", payload)

    def test_progress_and_failure_reports_remain_visible(self):
        self.assertEqual(compact_report({"running": "template-ink-parity.js"}),
                         {"running": "template-ink-parity.js"})
        failure = compact_report({"ok": False, "error": "render failed", "details": "x" * 1000})
        self.assertEqual(failure, {"ok": False, "error": "render failed"})

    def test_parity_uses_one_display_and_kills_stale_process_groups(self):
        parity = Path(__file__).with_name("render-parity.py").read_text()
        launcher = Path(__file__).parent / "ci" / "webkit.sh"
        launcher = launcher.read_text()
        runner = Path(__file__).with_name("run-webkit-regressions.py").read_text()
        template = Path(__file__).with_name("template-ink-parity.js").read_text()
        self.assertIn('os.environ.get("DISPLAY")', parity)
        self.assertIn("return run_process_group", parity)
        self.assertIn("start_new_session=True", parity)
        self.assertIn("terminate_process_group", parity)
        self.assertIn("xvfb-run -a -s", launcher)
        self.assertIn("WATERMARK_COMPACT_REPORTS", runner)
        self.assertIn("(templateIndex + 1) % 8", template)


class WebKitProcessTests(unittest.TestCase):
    def test_nonzero_browser_exit_is_a_failure(self):
        process = type("Process", (), {"pid": 42, "poll": lambda self: 7, "wait": lambda self, timeout: 7})()
        with patch("parity_process.subprocess.Popen", return_value=process):
            with self.assertRaisesRegex(RuntimeError, "exited with code 7"):
                run_process_group(["browser"], cwd=".", env={}, timeout=3)

    def test_timeout_terminates_the_entire_process_group(self):
        class HangingProcess:
            pid = 77

            def poll(self):
                return None

            def wait(self, timeout):
                raise subprocess.TimeoutExpired(["browser"], timeout)

        with patch("parity_process.subprocess.Popen", return_value=HangingProcess()), \
             patch("parity_process.os.killpg") as killpg:
            with self.assertRaisesRegex(RuntimeError, "timed out"):
                run_process_group(["browser"], cwd=".", env={}, timeout=3, grace=0)
        self.assertEqual(killpg.call_args_list[0].args, (77, signal.SIGTERM))
        self.assertEqual(killpg.call_args_list[1].args, (77, signal.SIGKILL))

    def test_webkit_timeout_has_ci_headroom_and_rejects_bad_values(self):
        self.assertEqual(timeout_seconds({}), 90)
        self.assertEqual(timeout_seconds({"WATERMARK_WEBKIT_TIMEOUT_SECONDS": "120"}), 120)
        for value in ("0", "9", "901", "bad"):
            with self.assertRaises(ValueError):
                timeout_seconds({"WATERMARK_WEBKIT_TIMEOUT_SECONDS": value})


if __name__ == "__main__":
    unittest.main()
