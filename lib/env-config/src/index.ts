import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

/**
 * Shared .env loader. The API server, the Vite config and the shell launchers
 * all use it, so the file is parsed in one place only.
 *
 * Real environment variables win, like dotenv. The one exception: an inherited
 * PORT / FRONTEND_PORT that is not a usable port (for example `PORT=0` in the
 * user shell) is replaced by the .env value.
 */

const PORT_KEYS = new Set(["PORT", "FRONTEND_PORT"]);

function isUsablePort(raw: string | undefined): boolean {
  const parsed = Number.parseInt(raw ?? "", 10);
  return Number.isInteger(parsed) && parsed > 0 && parsed < 65536;
}

export function loadEnvFile(filePath: string): boolean {
  let content: string;
  try {
    content = readFileSync(filePath, "utf8");
  } catch {
    return false;
  }

  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;

    const key = trimmed.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    const current = process.env[key];
    if (current === undefined || current === "") {
      process.env[key] = value;
    } else if (PORT_KEYS.has(key) && !isUsablePort(current)) {
      process.env[key] = value;
    }
  }

  return true;
}

/** First .env file from `startDir` up to two levels (package dir then repo root). */
export function findEnvFile(startDir: string = process.cwd()): string | undefined {
  let dir = resolve(startDir);
  for (let depth = 0; depth < 3; depth++) {
    const candidate = resolve(dir, ".env");
    if (existsSync(candidate)) return candidate;

    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

/**
 * Load the project .env file, if there is one.
 * Returns the path that was loaded.
 */
export function loadProjectEnv(startDir: string = process.cwd()): string | undefined {
  const envFile = findEnvFile(startDir);
  if (!envFile) return undefined;
  loadEnvFile(envFile);
  return envFile;
}

/**
 * Read a port from the environment. 0 and non numeric values are rejected,
 * because a random port breaks the frontend proxy.
 */
export function readPort(raw: string | undefined, fallback: number): number {
  if (isUsablePort(raw)) return Number.parseInt(raw as string, 10);

  if (raw !== undefined && raw !== "") {
    console.warn(`  ⚠️  Port invalide (${raw}) — utilisation du port ${fallback}`);
  }
  return fallback;
}
