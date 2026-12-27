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
ID = re.compile(r"[a-z][A-Za-z0-9]*(?:\.[a-z][A-Za-z0-9]*)+")
PLACEHOLDER = re.compile(r'\{\d+\}')


def messages(source):
    """Yield lines and literal translation keys from a Rust source file."""
    for token in TOKEN.finditer(source):
        key = token["raw"]
        if token["quoted"] is not None:
            key = json.loads(token["quoted"])
        if key is not None:
            yield source.count("\n", 0, token.start()) + 1, key


def unique_entries(entries):
    """Reject repeated IDs before the decoder can silently overwrite a translation."""
    result = {}
    for key, value in entries:
        if key in result:
            raise ValueError(f"duplicate ID {key!r}")
        result[key] = value
    return result


def read_catalog(path):
    """Read a flat JSON catalog with nonempty translations."""
    pack = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique_entries)
    if not isinstance(pack, dict) or not pack:
        raise ValueError("expected a nonempty object")
    for key, value in pack.items():
        if not ID.fullmatch(key):
            raise ValueError(f"invalid message ID {key!r}")
        if not isinstance(value, str) or not value.strip():
            raise ValueError(f"expected a nonempty string for {key!r}")
    return pack


def check(root):
    """Validate all native catalogs and every literal lookup, including optional modules and tests."""
    base = Path("crates/locales/src")
    packs = {}
    for tag in ("en", "ru", "zh-Hans"):
        path = base / f"{tag}.json"
        try:
            packs[tag] = read_catalog(root / path)
        except (OSError, ValueError) as error:
            yield f"{path}: {error}"
    if "en" not in packs:
        return

    english = packs.pop("en")
    for tag, pack in packs.items():
        path = base / f"{tag}.json"
        for key in sorted(english.keys() - pack.keys()):
            yield f"{path}: missing translation for {key!r}"
        for key in sorted(pack.keys() - english.keys()):
            yield f"{path}: unknown ID {key!r}"
        for key in sorted(english.keys() & pack.keys()):
            expected = sorted(PLACEHOLDER.findall(english[key]))
            if sorted(PLACEHOLDER.findall(pack[key])) != expected:
                yield f"{path}: placeholder mismatch for {key!r}"

    for directory in ("app", "crates", "features"):
        for path in sorted((root / directory).rglob("*.rs")):
            relative = path.relative_to(root)
            for line, key in messages(path.read_text(encoding="utf-8")):
                if not ID.fullmatch(key):
                    yield f"{relative}:{line}: invalid message ID {key!r}"
                elif key not in english:
                    yield f"{relative}:{line}: unknown ID {key!r}"


if __name__ == "__main__":
    problems = list(check(Path(__file__).resolve().parents[1]))
    if problems:
        sys.exit("\n".join(problems))
    print("Native desktop translation keys and placeholders verified.")
