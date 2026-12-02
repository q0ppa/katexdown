#!/usr/bin/env python3
"""Update release versions without committing, tagging, or publishing."""

import argparse
from pathlib import Path
import re


ROOT = Path(__file__).resolve().parents[1]
VERSION_FIELDS = {
    "CMakeLists.txt": r"(?m)^(project\(katexdown VERSION )([0-9]+\.[0-9]+\.[0-9]+)( LANGUAGES CXX\))$",
    "src/katexdown.json": r'(?m)^(\s*"Version": ")([0-9]+\.[0-9]+\.[0-9]+)(",?)$',
    "packaging/macos/Casks/katexdown.rb": r'(?m)^(  version ")([0-9]+\.[0-9]+\.[0-9]+)(")$',
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version", help="release version, e.g. 0.4.2 (without v)")
    parser.add_argument("--check", action="store_true", help="check versions without changing files")
    args = parser.parse_args()
    if not re.fullmatch(r"(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)", args.version):
        parser.error("version must be MAJOR.MINOR.PATCH, e.g. 0.4.2")

    # Validate every field before writing any files.
    updates = []
    for name, pattern in VERSION_FIELDS.items():
        path = ROOT / name
        text = path.read_text(encoding="utf-8")
        matches = list(re.finditer(pattern, text))
        if len(matches) != 1:
            parser.error(f"{name}: expected exactly one version field")
        match = matches[0]
        updated = text[:match.start(2)] + args.version + text[match.end(2):]
        updates.append((path, match[2], updated))

    if args.check:
        for path, old, _ in updates:
            print(f"{path.relative_to(ROOT)}: {old}")
        return int(any(old != args.version for _, old, _ in updates))

    for path, old, updated in updates:
        if old != args.version:
            path.write_text(updated, encoding="utf-8")
        print(f"{path.relative_to(ROOT)}: {old} -> {args.version}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
