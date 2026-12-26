#!/usr/bin/env python3
"""Check native desktop tt and format_tt literals against the bundled catalogs."""

import json
from pathlib import Path
import re
import sys


# Consume comments and unrelated strings first so examples inside them stay inert.
STRING = r'"(?:[^"\\]|\\.)*"'
TOKEN = re.compile(
    r"'(?:[^'\\]|\\.)'|"
    rf'//[^\n]*|/\*.*?\*/|r(?P<skip>#*)".*?"(?P=skip)|{STRING}|'
    rf'\b(?:format_)?tt\s*\(\s*(?:(?P<quoted>{STRING})|'
    r'r(?P<hashes>#*)"(?P<raw>.*?)"(?P=hashes))\s*[,)]',
    re.DOTALL,
)
PLACEHOLDER = re.compile(r'\{\d+\}')


def messages(source):
    """Yield lines and literal translation keys from a Rust source file."""
    for token in TOKEN.finditer(source):
        key = token["raw"]
        if token["quoted"] is not None:
            key = json.loads(token["quoted"])
        if key is not None:
            yield source.count("\n", 0, token.start()) + 1, key


def check(root):
    """Report untranslated literals and changed positional placeholders at their call sites."""
    web = root.parent / "legacy/web/app/i18n/locales"
    native = root / "crates/locales/src"
    packs = {}
    for tag in ("ru", "zh-Hans"):
        filename = f"{tag}.json"
        shared = json.loads((web / filename).read_text(encoding="utf-8"))
        additions = json.loads((native / filename).read_text(encoding="utf-8"))
        for key in sorted(additions.keys() & shared.keys()):
            yield f"crates/locales/src/{filename}: remove duplicate web translation for {key!r}"
        packs[tag] = additions | shared
    for file in sorted(web.glob("*.json")):
        if file.stem not in packs:
            yield f"Missing native support for web catalog {file.name}"
    # Check optional modules even when the local Cargo build omits those features.
    for pattern in ("app/src/**/*.rs", "crates/*/src/**/*.rs", "features/**/src/**/*.rs"):
        for path in sorted(root.glob(pattern)):
            relative = path.relative_to(root)
            if relative.parts[:2] in (("crates", "locales"), ("crates", "wire")):
                continue
            for line, key in messages(path.read_text(encoding="utf-8")):
                for tag, pack in packs.items():
                    value = pack.get(key)
                    if not value or not value.strip():
                        reason = "missing translation"
                    elif sorted(PLACEHOLDER.findall(key)) != sorted(PLACEHOLDER.findall(value)):
                        reason = "placeholder mismatch"
                    else:
                        continue
                    yield f"{relative}:{line}: {tag} {reason} for {key!r}"


if __name__ == "__main__":
    problems = list(check(Path(__file__).resolve().parents[1]))
    if problems:
        sys.exit("\n".join(problems))
    print("Native desktop translation keys and placeholders verified.")
