/**
 * NEXUS CONVERTER — Auth Service
 *
 * Inscription, connexion, hashage des mots de passe, génération/validation JWT.
 */

import bcryptjs from "bcryptjs";
import jwt, { type JwtPayload } from "jsonwebtoken";
import { v4 as uuid } from "uuid";
import { db, nowISO, todayISO } from "../database/db.js";

const { compare, hash } = bcryptjs;
const { sign, verify } = jwt;

const JWT_SECRET = process.env.JWT_SECRET || "nexus-converter-change-me-in-production";
const JWT_EXPIRES_IN = "7d";

export interface TokenPayload {
  userId: string;
  email: string;
  role: string;
}

export interface UserRow {
  id: string;
  email: string;
  password_hash: string | null;
  provider: string;
  provider_id: string | null;
  role: string;
  is_active: number;
  daily_count: number;
  daily_reset_at: string;
  subscription: string;
  sub_expires_at: string | null;
  created_at: string;
  updated_at: string;
}

// ─── Password hashing ────────────────────────────────────────────────────────

export async function hashPassword(password: string): Promise<string> {
  return hash(password, 12);
}

export async function verifyPassword(
  plain: string,
  hashed: string
): Promise<boolean> {
  return compare(plain, hashed);
}

// ─── JWT ─────────────────────────────────────────────────────────────────────

export function signToken(payload: TokenPayload): string {
  return sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    const decoded = verify(token, JWT_SECRET) as TokenPayload & JwtPayload;
    return {
      userId: decoded.userId,
      email: decoded.email,
      role: decoded.role,
    };
  } catch {
    return null;
  }
}

// ─── User queries ────────────────────────────────────────────────────────────

export function findUserByEmail(email: string): UserRow | undefined {
  const row = db
    .prepare("SELECT * FROM users WHERE email = ?")
    .get(email) as UserRow | undefined;
  return row;
}

export function findUserById(id: string): UserRow | undefined {
  const row = db
    .prepare("SELECT * FROM users WHERE id = ?")
    .get(id) as UserRow | undefined;
  return row;
}

export function isAdminEmail(email: string): boolean {
  const row = db
    .prepare("SELECT 1 FROM admin_emails WHERE email = ?")
    .get(email);
  return !!row;
}

export function createUser({
  email,
  password,
  provider = "email",
  providerId,
  role = "free",
}: {
  email: string;
  password?: string;
  provider?: string;
  providerId?: string;
  role?: string;
}): UserRow {
  const id = uuid();
  const now = nowISO();
  const today = todayISO();
  const passwordHash = password ? hashPasswordSync(password) : null;

  // If email matches admin_emails, force admin role
  const finalRole = isAdminEmail(email) ? "admin" : role;

  const stmt = db.prepare(
    `INSERT INTO users (
      id, email, password_hash, provider, provider_id, role,
      is_active, daily_count, daily_reset_at, subscription,
      sub_expires_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  stmt.run(
    id,
    email,
    passwordHash,
    provider,
    providerId ?? null,
    finalRole,
    1,
    0,
    today,
    "none",
    null,
    now,
    now
  );

  const user = findUserById(id);
  if (!user) {
    throw new Error("Failed to create user");
  }
  return user;
}

// Sync wrapper for bcrypt hash (used inside transaction)
const { hashSync } = bcryptjs;

function hashPasswordSync(password: string): string {
  return hashSync(password, 12);
}

// ─── Update daily count / reset ──────────────────────────────────────────────

export function resetDailyCountIfNeeded(user: UserRow): UserRow {
  const today = todayISO();
  if (user.daily_reset_at !== today) {
    db.prepare(
      "UPDATE users SET daily_count = 0, daily_reset_at = ?, updated_at = ? WHERE id = ?"
    ).run(today, nowISO(), user.id);
    return { ...user, daily_count: 0, daily_reset_at: today };
  }
  return user;
}

export function incrementDailyCount(userId: string): void {
  db.prepare(
    "UPDATE users SET daily_count = daily_count + 1, updated_at = ? WHERE id = ?"
  ).run(nowISO(), userId);
}

export function hasActiveSubscription(user: UserRow): boolean {
  if (user.subscription === "none") return false;
  if (!user.sub_expires_at) return false;
  return new Date(user.sub_expires_at) > new Date();
}

export function canDownload(user: UserRow): { allowed: boolean; reason?: string } {
  if (user.role === "admin") return { allowed: true };
  if (hasActiveSubscription(user)) return { allowed: true };

  const fresh = resetDailyCountIfNeeded(user);
  if (fresh.daily_count >= 5) {
    return {
      allowed: false,
      reason: "Limite quotidienne atteinte (5 conversions/jour). Passez à l'abonnement Premium pour un accès illimité.",
    };
  }
  return { allowed: true };
}
