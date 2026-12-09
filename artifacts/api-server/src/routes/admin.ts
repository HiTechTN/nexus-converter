/**
 * NEXUS CONVERTER — Admin Routes
 *
 * GET  /api/admin/stats           — Statistiques globales
 * GET  /api/admin/users           — Liste tous les utilisateurs
 * PUT  /api/admin/users/:id/role  — Changer le rôle d'un utilisateur
 * PUT  /api/admin/users/:id/sub   — Activer/désactiver abonnement
 * DELETE /api/admin/users/:id     — Supprimer un utilisateur
 */

import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { db, nowISO } from "../database/db.js";
import { findUserById } from "../services/auth.js";
import { AdminRequest } from "../middleware/admin.js";

const router = Router();

// ─── Stats ───────────────────────────────────────────────────────────────────

router.get("/stats", (_req: AdminRequest, res: Response) => {
  const totalUsers = db
    .prepare("SELECT COUNT(*) AS c FROM users")
    .get() as { c: number };
  const totalDownloads = db
    .prepare("SELECT COUNT(*) AS c FROM downloads")
    .get() as { c: number };
  const byRole = db
    .prepare("SELECT role, COUNT(*) AS c FROM users GROUP BY role")
    .all() as Array<{ role: string; c: number }>;
  const bySubscription = db
    .prepare("SELECT subscription, COUNT(*) AS c FROM users GROUP BY subscription")
    .all() as Array<{ subscription: string; c: number }>;

  return res.json({
    totalUsers: totalUsers.c,
    totalDownloads: totalDownloads.c,
    usersByRole: byRole,
    usersBySubscription: bySubscription,
  });
});

// ─── List users ──────────────────────────────────────────────────────────────

router.get("/users", (_req: AdminRequest, res: Response) => {
  const rows = db
    .prepare(
      "SELECT id, email, role, is_active, daily_count, subscription, sub_expires_at, created_at FROM users ORDER BY created_at DESC"
    )
    .all() as Array<{
      id: string;
      email: string;
      role: string;
      is_active: number;
      daily_count: number;
      subscription: string;
      sub_expires_at: string | null;
      created_at: string;
    }>;

  return res.json({ users: rows });
});

// ─── Change role ─────────────────────────────────────────────────────────────

const roleSchema = z.object({
  role: z.enum(["free", "premium", "admin"]),
});

router.put("/users/:id/role", (req: AdminRequest, res: Response) => {
  const parsed = roleSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: "Rôle invalide",
      details: parsed.error.issues.map((i) => i.message).join("; "),
    });
  }

  const { id } = req.params as { id: string };
  const { role } = parsed.data;

  const user = findUserById(id);
  if (!user) {
    return res.status(404).json({ error: "Utilisateur introuvable", code: "USER_NOT_FOUND" });
  }

  db.prepare(
    "UPDATE users SET role = ?, updated_at = ? WHERE id = ?"
  ).run(role, nowISO(), id);

  return res.json({ message: "Rôle mis à jour", id, role });
});

// ─── Subscription toggle ─────────────────────────────────────────────────────

const subSchema = z.object({
  subscription: z.enum(["none", "monthly", "yearly"]),
  expires_in_days: z.number().optional(),
});

router.put("/users/:id/sub", (req: AdminRequest, res: Response) => {
  const parsed = subSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: "Données invalides",
      details: parsed.error.issues.map((i) => i.message).join("; "),
    });
  }

  const { id } = req.params as { id: string };
  const { subscription, expires_in_days } = parsed.data;

  const user = findUserById(id);
  if (!user) {
    return res.status(404).json({ error: "Utilisateur introuvable", code: "USER_NOT_FOUND" });
  }

  let subExpiresAt: string | null = null;
  if (subscription !== "none") {
    const now = new Date();
    const expires = new Date(now);
    if (expires_in_days) {
      expires.setDate(now.getDate() + expires_in_days);
    } else if (subscription === "monthly") {
      expires.setMonth(now.getMonth() + 1);
    } else {
      expires.setFullYear(now.getFullYear() + 1);
    }
    subExpiresAt = expires.toISOString();
  }

  db.prepare(
    "UPDATE users SET subscription = ?, sub_expires_at = ?, updated_at = ? WHERE id = ?"
  ).run(subscription, subExpiresAt, nowISO(), id);

  return res.json({
    message: "Abonnement mis à jour",
    id,
    subscription,
    sub_expires_at: subExpiresAt,
  });
});

// ─── Delete user ─────────────────────────────────────────────────────────────

router.delete("/users/:id", (req: AdminRequest, res: Response) => {
  const { id } = req.params as { id: string };

  // Prevent self-deletion
  if (req.user && req.user.id === id) {
    return res.status(400).json({
      error: "Impossible de supprimer votre propre compte",
      code: "CANNOT_DELETE_SELF",
    });
  }

  const user = findUserById(id);
  if (!user) {
    return res.status(404).json({ error: "Utilisateur introuvable", code: "USER_NOT_FOUND" });
  }

  db.prepare("DELETE FROM users WHERE id = ?").run(id);

  return res.json({ message: "Utilisateur supprimé", id });
});

export default router;
