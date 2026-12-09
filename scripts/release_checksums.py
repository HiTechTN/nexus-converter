#!/usr/bin/env python3
"""Generate or verify SHA256SUMS for release assets.

Usage:
  release_checksums.py generate <dir> <out-file>
  release_checksums.py verify <dir> <sums-file>

Asset names are kept WHOLE (spaces included), sorted by name, and
compared as dictionaries in verify mode, so a name like
"NEXUS Converter 2.0.5-portable.exe" can never be truncated and the
order of lines never matters.
"""

import hashlib
import os
import sys


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def collect_files(directory: str) -> dict:
    """name -> path for every file, recursing into subfolders.

    GitHub flattens subfolders on upload, so the asset name is the
    base name. Two files with the same base name would collide on
    GitHub: fail loudly instead.
    """
    found = {}
    for root, _dirs, files in os.walk(directory):
        for name in files:
            if name.startswith("SHA256SUMS-"):
                continue
            if name in found:
                print(f"::error::Duplicate asset name: {name}", file=sys.stderr)
                raise SystemExit(1)
            found[name] = os.path.join(root, name)
    return found


def generate(directory: str, out_file: str) -> int:
    files = collect_files(directory)
    if not files:
        print(f"::error::No files to checksum in {directory}", file=sys.stderr)
        return 1
    with open(out_file, "w", encoding="utf-8") as fh:
        for name in sorted(files):
            fh.write(f"{sha256(files[name])}  {name}\n")
    return 0


def parse_sums(path: str) -> dict:
    result = {}
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.rstrip("\n")
            if not line.strip():
                continue
            digest, _, name = line.partition("  ")
            if not name:
                digest, _, name = line.partition(" ")
            name = name.strip()
            if name in result:
                print(f"::error::Duplicate entry for {name!r}", file=sys.stderr)
                raise SystemExit(1)
            result[name] = digest.strip()
    return result


def verify(directory: str, sums_file: str) -> int:
    expected = parse_sums(sums_file)
    actual = {name: sha256(path) for name, path in collect_files(directory).items()}
    problems = []
    for name in sorted(set(expected) | set(actual)):
        if name not in actual:
            problems.append(f"missing uploaded asset: {name}")
        elif name not in expected:
            problems.append(f"unexpected uploaded asset: {name}")
        elif expected[name] != actual[name]:
            problems.append(f"checksum mismatch: {name}")
    if problems:
        for problem in problems:
            print(f"::error::{problem}", file=sys.stderr)
        return 1
    print(f"All {len(actual)} uploaded assets match their checksums.")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 4 or sys.argv[1] not in ("generate", "verify"):
        print(__doc__, file=sys.stderr)
        raise SystemExit(2)
    mode, directory, target = sys.argv[1], sys.argv[2], sys.argv[3]
    raise SystemExit(generate(directory, target) if mode == "generate" else verify(directory, target))
