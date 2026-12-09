#!/usr/bin/env bash
# Check that every package.json version matches.
#
# Usage: scripts/check-version.sh [version]   (no "v")
#        scripts/check-version.sh             (reads GITHUB_REF_NAME)
#
# With a version argument, that version is the expected one.
# Without an argument on a tag (GITHUB_REF_NAME=vX.Y.Z), the tag is
# the expected one. Without an argument on a branch, the root
# package.json version is the expected one, so CI only checks that
# all package versions agree with each other.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

VERSION="${1:-}"
if [ -z "$VERSION" ]; then
  case "${GITHUB_REF_NAME:-}" in
    v[0-9]*.[0-9]*.[0-9]*) VERSION="${GITHUB_REF_NAME#v}" ;;
    *) VERSION="$(node -p "require('./package.json').version")" ;;
  esac
fi

if ! printf '%s' "$VERSION" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$'; then
  echo "::error::Version '$VERSION' is not a plain X.Y.Z version. Nothing was published."
  exit 1
fi

fail=0
while IFS= read -r file; do
  found="$(node -p "try { require('./$file').version } catch (e) { '' }" 2>/dev/null || true)"
  if [ -z "$found" ]; then
    echo "::error::Could not read version in $file"
    fail=1
  elif [ "$found" != "$VERSION" ]; then
    echo "::error::Version mismatch in $file: expected $VERSION but package.json says $found"
    fail=1
  else
    echo "OK  $file  $found"
  fi
done < <(find . -name package.json -not -path '*/node_modules/*' -not -path './.git/*' | sort)

if [ "$fail" -ne 0 ]; then
  echo "::error::Version $VERSION does not match all package versions. Nothing was published."
  exit 1
fi

echo "Version check OK: all package versions are $VERSION."
