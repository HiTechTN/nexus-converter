#!/usr/bin/env bash
# Package the API server as a standalone zip.
#
# The zip contains dist/, node_modules/ (installed flat with npm, with
# the two workspace libraries env-config and api-zod copied in as real
# folders) and package.json. After unzip, `node dist/index.js` starts
# with no workspace and no package install.
#
# A flat node_modules is needed: the pnpm virtual store keeps the links
# between modules in symlinks, and a zip cannot keep them working.
# npm install --omit=dev lays the same production modules out flat.
#
# Usage: scripts/package-api.sh <version>
# Writes: release/nexus-api-server-<version>.zip
set -euo pipefail

VERSION="${1:?usage: package-api.sh <version>}"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

# 1. Copy the built server and the two workspace libraries.
mkdir -p "$STAGE/api/node_modules/@workspace/env-config" \
         "$STAGE/api/node_modules/@workspace/api-zod"
cp -rL artifacts/api-server/dist "$STAGE/api/dist"
cp artifacts/api-server/package.json "$STAGE/api/package.json"
cp -rL lib/env-config/dist lib/env-config/package.json "$STAGE/api/node_modules/@workspace/env-config/"
cp -rL lib/api-zod/dist lib/api-zod/package.json "$STAGE/api/node_modules/@workspace/api-zod/"

# 2. Remove test folders and source maps. The server does not need them.
find "$STAGE/api/dist" -type d -name __tests__ -prune -exec rm -rf {} +
find "$STAGE/api" -name "*.map" -delete

# 3. Install the production modules flat. The staged package.json uses
# `workspace:*` for the two libraries, which npm cannot read. Rewrite
# those to `*`; the folders are already in node_modules, so npm keeps
# them and installs the rest flat. Scripts stay on, so the
# better-sqlite3 native module is built.
cd "$STAGE/api"
node -e "const fs=require('fs'); const p=JSON.parse(fs.readFileSync('package.json','utf8')); for (const k of ['@workspace/env-config','@workspace/api-zod']) if (p.dependencies && p.dependencies[k]) p.dependencies[k]='*'; fs.writeFileSync('package.json', JSON.stringify(p, null, 2)+'\n')"
npm install --omit=dev --no-audit --no-fund --loglevel=error

# 4. Basic start instructions.
cat > LISEZ-MOI.txt <<'EOF'
NEXUS CONVERTER - API server (autonome)

Demarre avec :
  node dist/index.js

Aucune installation n'est requise : node_modules est inclus.
Variables utiles : PORT (3000), TMP_DIR, DB_PATH, FRONTEND_DIST.
Le dossier web (nexus-web-<version>.zip) se place dans ../media-converter/dist
ou se designe avec FRONTEND_DIST.
EOF

mkdir -p "$ROOT/release"
rm -f "$ROOT/release/nexus-api-server-$VERSION.zip"
zip -qr "$ROOT/release/nexus-api-server-$VERSION.zip" . -x "*.map"
ls -lh "$ROOT/release/nexus-api-server-$VERSION.zip"
