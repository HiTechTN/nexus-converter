#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════════════
# NEXUS CONVERTER — Utilitaires de ports
# ═══════════════════════════════════════════════════════════════════════════════

# Vérifie qu'une valeur est un port utilisable
# Usage: is_valid_port <port>
is_valid_port() {
  [[ "${1:-}" =~ ^[0-9]+$ ]] && (( $1 > 0 && $1 < 65536 ))
}

# Vérifie si un port est utilisé
# Usage: port_in_use <port>
port_in_use() {
  local port="$1"

  if [[ "$OSTYPE" == "linux-gnu"* ]]; then
    if command -v ss &>/dev/null; then
      ss -tln "sport = :$port" 2>/dev/null | grep -q ":$port"
      return $?
    elif command -v netstat &>/dev/null; then
      netstat -tln 2>/dev/null | grep -q ":$port "
      return $?
    fi
  elif [[ "$OSTYPE" == "darwin"* ]]; then
    netstat -an 2>/dev/null | grep -q "\.$port "
    return $?
  fi

  # Fallback: tester une connexion bash /dev/tcp
  timeout 1 bash -c "echo >/dev/tcp/127.0.0.1/$port" 2>/dev/null
  return $?
}

# Trouve un port disponible dans une plage donnée
# Usage: find_available_port <port_de_départ> <port_de_fin>
find_available_port() {
  local start_port="${1:-3000}"
  local end_port="${2:-3100}"
  local port

  for ((port = start_port; port <= end_port; port++)); do
    if ! port_in_use "$port"; then
      echo "$port"
      return 0
    fi
  done

  # Aucun port libre dans la plage : prendre le dernier
  echo "$end_port"
  return 1
}

# Lit PORT et FRONTEND_PORT avec le loader Node partagé (@workspace/env-config),
# le même que l'API et Vite. Les deux variables sont exportées, et restent
# vides quand .env ne les définit pas.
# Usage: read_env_ports
read_env_ports() {
  local module="lib/env-config/dist/index.js"

  if [[ ! -f "$module" ]]; then
    pnpm --filter @workspace/env-config run build >/dev/null 2>&1 || true
  fi

  local ports=""
  if [[ -f "$module" ]]; then
    ports=$(node -e '
      import("./lib/env-config/dist/index.js").then((m) => {
        m.loadProjectEnv(process.cwd());
        process.stdout.write(`${process.env.PORT ?? ""} ${process.env.FRONTEND_PORT ?? ""}`);
      });
    ' 2>/dev/null) || ports=""
  fi

  read -r PORT FRONTEND_PORT <<< "$ports"
  PORT="${PORT:-}"
  FRONTEND_PORT="${FRONTEND_PORT:-}"
  export PORT FRONTEND_PORT
}

# Choisit deux ports libres et distincts, puis les exporte.
# PORT / FRONTEND_PORT du shell ou de .env sont gardés quand ils sont utilisables.
# Usage: pick_ports
pick_ports() {
  read_env_ports

  local api_port="${PORT:-3000}"
  local web_port="${FRONTEND_PORT:-5173}"

  if ! is_valid_port "$api_port" || port_in_use "$api_port"; then
    api_port=$(find_available_port 3000 3100)
  fi

  if ! is_valid_port "$web_port" || [[ "$web_port" == "$api_port" ]] || port_in_use "$web_port"; then
    web_port=$(find_available_port "$((api_port + 1))" "$((api_port + 100))")
  fi

  PORT="$api_port"
  FRONTEND_PORT="$web_port"
  export PORT FRONTEND_PORT
}
