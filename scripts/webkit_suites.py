"""One partitioning rule for CI and local WebKit reproduction. No GTK required."""
import json
from pathlib import Path
import re

REGISTRY = json.loads(Path(__file__).with_name("ui-checks.json").read_text())
# Round-robin keeps the destructive last check last within its own WebView.
SHARDS = {"core": 2, "extended": 3}
SIZES = {"core": (1100, 720), "extended": (1440, 920), "release": (1100, 720)}


def matrix():
    return {"include": [
        {"suite": suite, "shard": f"{index}/{total}"}
        for suite, total in SHARDS.items()
        for index in range(1, total + 1)
    ]}


def select_checks(args):
    """Return scripts and the default viewport. Explicit filenames remain supported."""
    if not args or args[0] != "--suite":
        if any(arg.startswith("--") for arg in args):
            raise ValueError("Use --suite before --shard")
        return args or REGISTRY["core"] + REGISTRY["extended"], SIZES["extended"]
    if len(args) not in (2, 4) or args[1] not in (*SIZES, "all"):
        raise ValueError("Use --suite core|extended|release|all [--shard i/n]")
    suite = args[1]
    names = REGISTRY["core"] + REGISTRY["extended"] if suite == "all" else REGISTRY[suite]
    if len(args) == 4:
        if args[2] != "--shard" or not re.fullmatch(r"[1-9]\d*/[1-9]\d*", args[3]):
            raise ValueError("Expected one-based --shard i/n")
        index, total = map(int, args[3].split("/"))
        if not index <= total <= len(names):
            raise ValueError("Invalid or empty WebKit shard")
        names = names[index - 1::total]
    if not names:
        raise ValueError("Refusing an empty WebKit suite")
    return names, SIZES.get(suite, SIZES["extended"])


if __name__ == "__main__":
    print(json.dumps(matrix(), separators=(",", ":")))
