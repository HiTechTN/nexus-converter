/**
 * NEXUS CONVERTER — Database Service (SQLite)
 *
 * Initialise la base de données, exécute le schéma et expose l'instance db.
 */

import Database from "better-sqlite3";
import { existsSync, mkdirSync } from "fs";
import { join } from "path";
import { readFileSync } from "fs";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = join(__filename, "..");

const DB_PATH = process.env.DB_PATH || "./data/nexus.db";

// Ensure data directory exists
const dbDir = join(DB_PATH, "..");
if (!existsSync(dbDir)) {
  mkdirSync(dbDir, { recursive: true });
}

export const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

// ─── Initialize schema ───────────────────────────────────────────────────────

export function initDatabase(): void {
  const schemaPath = join(__dirname, "schema.sql");
  const schema = readFileSync(schemaPath, "utf-8");
  db.exec(schema);

  // Ensure admin emails exist (idempotent)
  const insertAdmin = db.prepare(
    "INSERT OR IGNORE INTO admin_emails (email, added_at) VALUES (?, datetime('now'))"
  );
  insertAdmin.run("azmi.hitech@gmail.com");
  insertAdmin.run("azmi@hitech.tn");

  console.log("[DB] SQLite initialized at", DB_PATH);
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

export function nowISO(): string {
  return new Date().toISOString();
}

export function todayISO(): string {
  return new Date().toISOString().split("T")[0];
}
