#!/usr/bin/env python3
"""Run browser regression scripts in Tauri's Linux rendering engine.

Requires system PyGObject, WebKitGTK 4.1 and a running Vite dev server:
    GDK_BACKEND=x11 xvfb-run -a python3 scripts/run-webkit-regressions.py http://127.0.0.1:1422
"""
import json
import os
from pathlib import Path
import sys
from webkit_suites import select_checks
from webkit_report import compact_report, write_report
from webkit_runner_config import timeout_seconds

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import GLib, Gtk, WebKit2  # noqa: E402

scripts = Path(__file__).resolve().parent
try:
    checks, (default_width, default_height) = select_checks(sys.argv[2:])
except ValueError as error:
    raise SystemExit(str(error)) from error

result = 1
current_check = "page load"
timeout_id = None
execution_started = False
check_timeout_seconds = timeout_seconds(os.environ)
manager = WebKit2.UserContentManager()
manager.register_script_message_handler("regression")


def timeout():
    print(f"WebKit regression timed out during {current_check}", file=sys.stderr, flush=True)
    Gtk.main_quit()
    return False


def arm_timeout():
    global timeout_id
    if timeout_id is not None:
        GLib.source_remove(timeout_id)
    timeout_id = GLib.timeout_add_seconds(check_timeout_seconds, timeout)


def received(_manager, message):
    global result, current_check
    report = json.loads(message.get_js_value().to_string())
    report_file = os.environ.get("WATERMARK_REPORT_FILE")
    if report_file:
        payload = write_report(report, report_file)
    elif os.environ.get("WATERMARK_COMPACT_REPORTS") == "1":
        payload = compact_report(report)
    else:
        payload = report
    print(json.dumps(payload, ensure_ascii=False), flush=True)
    if report.get("running") or report.get("progress"):
        current_check = report.get("running") or report["progress"]
        arm_timeout()
        return
    reports = report.get("reports", [])
    complete = [entry["name"] for entry in reports] == checks
    if report.get("ok") and not complete:
        print("Missing or reordered WebKit results", file=sys.stderr)
    result = 0 if report.get("ok") and complete else 1
    if result == 0 and os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
            elapsed = sum(item["durationMs"] for item in reports) / 1000
            print(f"### WebKit · {len(reports)} checks · {elapsed:.1f} s", file=summary)
            for item in sorted(reports, key=lambda row: -row["durationMs"])[:5]:
                print(f"- {Path(item['name']).name} — {item['durationMs']} ms", file=summary)
    Gtk.main_quit()


manager.connect("script-message-received::regression", received)
# Each invocation owns its storage. Import/restore tests retain IndexedDB
# within this context, without inheriting fonts or sessions from older runs.
view = WebKit2.WebView(web_context=WebKit2.WebContext.new_ephemeral(), user_content_manager=manager)
window = Gtk.Window()
window.set_default_size(int(os.environ.get("WATERMARK_TEST_WIDTH", default_width)), int(os.environ.get("WATERMARK_TEST_HEIGHT", default_height)))
window.add(view)
window.show_all()


def loaded(_view, event):
    global execution_started
    if event != WebKit2.LoadEvent.FINISHED:
        return
    if _view.get_uri() in (None, "about:blank"):
        return
    if execution_started:
        print(f"Page reloaded during {current_check}; keep sources unchanged while regressions run", file=sys.stderr, flush=True)
        Gtk.main_quit()
        return
    execution_started = True
    sources = json.dumps([{ "name": name, "source": (scripts / name).read_text() } for name in checks])
    javascript = """
    (async () => {
      const started = performance.now();
      while (!document.querySelector('.design-canvas')) {
        if (performance.now() - started > 10000) throw new Error('Editor not ready: ' + document.body.innerText.slice(0, 500));
        await new Promise(r => setTimeout(r, 20));
      }
      const reports = [];
      for (const check of CHECKS) {
        window.webkit.messageHandlers.regression.postMessage(JSON.stringify({running: check.name}));
        const start = performance.now();
        try {
          const report = await (0, eval)(check.source);
          reports.push({name: check.name, report, durationMs: Math.round(performance.now() - start)});
          // A check may unmount React while a Tauri promise is still resolving.
          // Give WebKit's callback registry one turn to retire those callbacks
          // before the next check reuses the same page.
          await new Promise(resolve => setTimeout(resolve, 120));
        }
        catch (error) { throw new Error(check.name + ': ' + String(error)); }
      }
      return reports;
    })().then(reports => window.webkit.messageHandlers.regression.postMessage(JSON.stringify({ok: true, reports})),
      error => window.webkit.messageHandlers.regression.postMessage(JSON.stringify({ok: false, error: String(error)})));
    """.replace("CHECKS", sources)
    view.evaluate_javascript(javascript, -1, None, None, None, None, None)


view.connect("load-changed", loaded)
def load_failed(_view, _event, uri, error):
    print(f"Unable to load {uri}: {error.message}", file=sys.stderr, flush=True)
    Gtk.main_quit()
    return True


view.connect("load-failed", load_failed)
view.load_uri(sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:1422")
arm_timeout()
Gtk.main()
sys.exit(result)
