"""Regression tests for the bounded WebKit parity report transport."""
import json
import tempfile
import unittest
from pathlib import Path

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
        self.assertIn("start_new_session=True", parity)
        self.assertIn("killpg(process.pid", parity)
        self.assertIn("xvfb-run -a -s", launcher)
        self.assertIn("WATERMARK_COMPACT_REPORTS", runner)
        self.assertIn("(templateIndex + 1) % 8", template)


if __name__ == "__main__":
    unittest.main()
