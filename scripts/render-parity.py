#!/usr/bin/env python3
"""Compare WebKit ink with the actual Rust renderer, including every bundled layout."""
import base64
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import os
import signal
import selectors
import time

repo = Path(__file__).resolve().parent.parent
url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:1422"
runner = [sys.executable, str(repo / "scripts/run-webkit-regressions.py"), url]
browser = runner if os.environ.get("DISPLAY") else ["xvfb-run", "-a", *runner]


def browser_env(report_file=None):
    env = {**os.environ, "WATERMARK_COMPACT_REPORTS": "1"}
    if report_file is not None:
        env["WATERMARK_REPORT_FILE"] = str(report_file)
    return env


def run_browser(script, report_file=None, timeout=300):
    process = subprocess.Popen(
        [*browser, script], cwd=repo, env=browser_env(report_file), start_new_session=True
    )
    try:
        return process.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGTERM)
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            process.wait()
        raise RuntimeError(f"WebKit parity timed out after {timeout}s: {script}")


def kill_process_group(process):
    if process.poll() is None:
        os.killpg(process.pid, signal.SIGTERM)
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            process.wait()


def native(test, directory):
    subprocess.run(["cargo", "test", "--manifest-path", str(repo / "src-tauri/Cargo.toml"),
                    "--lib", "--locked", test, "--", "--ignored", "--nocapture"], cwd=repo, check=True,
                   env={**os.environ, "YINGKUANG_PARITY_DIR": str(directory)})


def compare_templates(directory):
    # Keep the frozen requests out of the CI log. Forward progress and failures.
    path = directory / "template-ink.json"
    report_file = directory / "template-ink-report.json"
    with subprocess.Popen(
        [*browser, "template-ink-parity.js"], cwd=repo, env=browser_env(report_file),
        stdout=subprocess.PIPE, text=True, encoding="utf-8", start_new_session=True,
    ) as process:
        selector = selectors.DefaultSelector()
        selector.register(process.stdout, selectors.EVENT_READ)
        deadline = time.monotonic() + 300
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                kill_process_group(process)
                raise RuntimeError("WebKit template parity timed out after 300s")
            ready = selector.select(min(5, remaining))
            if not ready:
                continue
            line = process.stdout.readline()
            if not line:
                break
            event = json.loads(line)
            if not event.get("ok"):
                print(line, end="", flush=True)
                continue
            result = json.loads(report_file.read_text(encoding="utf-8"))["reports"][0]["report"]
            if not result["templates"] or result["official"] != result["templates"] * 72:
                raise RuntimeError("Incomplete official template coverage")
            if result["outputCases"] != result["templates"] * 160:
                raise RuntimeError("Incomplete exact canvas and partial EXIF coverage")
            if result["small"] < 76:
                raise RuntimeError("Incomplete small JPEG coverage")
            if result["tracked"] != 200 or result["weighted"] != 48 or result["large"] != 24 or len(result["results"]) != sum(result[k] for k in ("official", "outputCases", "tracked", "small", "weighted", "large")):
                raise RuntimeError("Incomplete letter spacing coverage")
            (directory / "sheets.json").write_text(json.dumps(result["sheets"], ensure_ascii=False), encoding="utf-8")
            path.write_text(json.dumps(result["results"], ensure_ascii=False), encoding="utf-8")
            print(f'{result["templates"]} templates, {result["official"]} layouts, '
                  f'{result["outputCases"]} output combinations, {result["small"]} small outputs, {result["tracked"]} tracking cases, {result["weighted"]} weight cases, {result["large"]} large type cases', flush=True)
    if process.returncode or not path.exists():
        raise SystemExit("WebKit did not produce a complete template comparison")
    native("compare_sheet_separators", directory)
    native("compare_template_ink", directory)


with tempfile.TemporaryDirectory(prefix="yingkuang-parity-") as directory:
    root = Path(directory)
    native("preview_parity_fixtures", root)
    fixtures = {path.stem: "data:image/png;base64," + base64.b64encode(path.read_bytes()).decode()
                for path in root.glob("*.png")}
    source = (repo / "scripts/render-parity-regression.js").read_text()
    check = root / "check.js"
    check.write_text(source.replace("__FIXTURES__", json.dumps(fixtures)))
    run_browser(str(check), root / "check-report.json")
    compare_templates(root)
