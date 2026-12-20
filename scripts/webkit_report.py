"""Keep large WebKit reports out of CI's stdout transport."""
import json
from pathlib import Path


def compact_report(report):
    if report.get("running"):
        return {"running": report["running"]}
    if report.get("progress"):
        return {"progress": report["progress"]}
    if not report.get("ok"):
        return {"ok": False, "error": str(report.get("error", "WebKit regression failed"))}
    return {
        "ok": True,
        "reports": [
            {"name": entry.get("name", ""), "durationMs": entry.get("durationMs", 0)}
            for entry in report.get("reports", [])
        ],
    }


def write_report(report, path):
    destination = Path(path)
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(json.dumps(report, ensure_ascii=False), encoding="utf-8")
    return compact_report(report)
