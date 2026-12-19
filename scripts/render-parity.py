#!/usr/bin/env python3
"""Compare WebKit ink with the actual Rust renderer, including every bundled layout."""
import base64
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

repo = Path(__file__).resolve().parent.parent
browser = ["xvfb-run", "-a", sys.executable, str(repo / "scripts/run-webkit-regressions.py"),
           sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:1422"]


def native(test, directory):
    subprocess.run(["cargo", "test", "--manifest-path", str(repo / "src-tauri/Cargo.toml"),
                    "--lib", "--locked", test, "--", "--ignored", "--nocapture"], cwd=repo, check=True,
                   env={**os.environ, "YINGKUANG_PARITY_DIR": str(directory)})


def compare_templates(directory):
    # Keep the frozen requests out of the CI log. Forward progress and failures.
    path = directory / "template-ink.json"
    with subprocess.Popen([*browser, "template-ink-parity.js"], cwd=repo,
                          stdout=subprocess.PIPE, text=True, encoding="utf-8") as process:
        for line in process.stdout:
            event = json.loads(line)
            if not event.get("ok"):
                print(line, end="", flush=True)
                continue
            result = event["reports"][0]["report"]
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
    subprocess.run([*browser, str(check)], cwd=repo, check=True)
    compare_templates(root)
