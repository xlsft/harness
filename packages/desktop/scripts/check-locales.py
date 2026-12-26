#!/usr/bin/env python3
"""Check native desktop tt and format_tt literals against the bundled catalogs."""

import json
from pathlib import Path
import re
import sys


CALL = re.compile(r'\b(?:format_)?tt\s*\(\s*("(?:[^"\\]|\\.)*")\s*[,)]')
PLACEHOLDER = re.compile(r'\{\d+\}')


def check(root):
    """Report untranslated literals and changed positional placeholders at their call sites."""
    directory = root / "crates/locales/src"
    packs = {
        tag: json.loads((directory / f"{tag}.json").read_text(encoding="utf-8"))
        for tag in ("ru", "zh-Hans")
    }
    for pattern in ("app/src/**/*.rs", "crates/*/src/**/*.rs", "features/*/src/**/*.rs"):
        for path in sorted(root.glob(pattern)):
            relative = path.relative_to(root)
            if relative.parts[:2] in (("crates", "locales"), ("crates", "wire")):
                continue
            source = path.read_text(encoding="utf-8")
            for call in CALL.finditer(source):
                key = json.loads(call.group(1))
                for tag, pack in packs.items():
                    value = pack.get(key)
                    if not value or not value.strip():
                        reason = "missing translation"
                    elif sorted(PLACEHOLDER.findall(key)) != sorted(PLACEHOLDER.findall(value)):
                        reason = "placeholder mismatch"
                    else:
                        continue
                    line = source.count("\n", 0, call.start()) + 1
                    yield f"{relative}:{line}: {tag} {reason} for {key!r}"


if __name__ == "__main__":
    problems = list(check(Path(__file__).resolve().parents[1]))
    if problems:
        sys.exit("\n".join(problems))
    print("Native desktop translation keys and placeholders verified.")
