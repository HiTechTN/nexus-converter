#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# NEXUS CONVERTER — Lancement développement
# Lit .env avec le loader partagé, choisit des ports libres, puis lance
# l'API et le frontend.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

# shellcheck disable=SC1091
source "lib/ports.sh"

pick_ports

echo "[i] API       : http://localhost:$PORT"
echo "[i] Frontend  : http://localhost:$FRONTEND_PORT"
echo ""

exec concurrently \
  --names "api,web" \
  --prefix-colors "blue,magenta" \
  "pnpm --filter @workspace/api-server run dev" \
  "pnpm --filter @workspace/media-converter run dev"
