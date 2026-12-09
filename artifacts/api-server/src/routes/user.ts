/**
 * NEXUS CONVERTER — User Routes
 *
 * GET  /api/user/profile          — Profil complet
 * GET  /api/user/downloads        — Historique des conversions
 * POST /api/user/subscribe        — Activer un abonnement (simulé)
 */

import { Router, type Request, type Response } from "express";
import { z } from "zod";
import {
  findUserById,
  hasActiveSubscription,
  resetDailyCountIfNeeded,
} from "../services/auth.js";
import { db, nowISO } from "../database/db.js";
import { v4 as uuid } from "uuid";
import { AuthRequest } from "../middleware/auth.js";

const router = Router();

// ─── Profile ─────────────────────────────────────────────────────────────────

router.get("/profile", (req: AuthRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: "Non authentifié", code: "UNAUTHENTICATED" });
  }

  const user = findUserById(req.user.id);
  if (!user) {
    return res.status(404).json({ error: "Utilisateur introuvable", code: "USER_NOT_FOUND" });
  }

  const fresh = resetDailyCountIfNeeded(user);

  return res.json({
    user: {
      id: fresh.id,
      email: fresh.email,
      role: fresh.role,
      subscription: fresh.subscription,
      sub_expires_at: fresh.sub_expires_at,
      daily_count: fresh.daily_count,
      daily_limit: fresh.role === "admin" || hasActiveSubscription(fresh) ? -1 : 5,
      daily_reset_at: fresh.daily_reset_at,
      is_active: fresh.is_active,
      created_at: fresh.created_at,
      has_active_subscription: hasActiveSubscription(fresh),
    },
  });
});

// ─── Download history ────────────────────────────────────────────────────────

router.get("/downloads", (req: AuthRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: "Non authentifié", code: "UNAUTHENTICATED" });
  }

  const rows = db
    .prepare(
      "SELECT * FROM downloads WHERE user_id = ? ORDER BY created_at DESC LIMIT 50"
    )
    .all(req.user.id) as Array<{
      id: string;
      url: string | null;
      format: string;
      quality: string;
      file_name: string | null;
      file_size: number | null;
      status: string;
      created_at: string;
      completed_at: string | null;
    }>;

  return res.json({ downloads: rows });
});

// ─── Subscribe (simulé — pas de vrai paiement ici) ───────────────────────────

const subscribeSchema = z.object({
  plan: z.enum(["monthly", "yearly"]),
});

router.post("/subscribe", (req: AuthRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: "Non authentifié", code: "UNAUTHENTICATED" });
  }

  const parsed = subscribeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: "Plan invalide",
      details: parsed.error.issues.map((i: { message: string }) => i.message).join("; "),
    });
  }

  const { plan } = parsed.data;
  const now = new Date();
  const expires = new Date(now);
  if (plan === "monthly") {
    expires.setMonth(now.getMonth() + 1);
  } else {
    expires.setFullYear(now.getFullYear() + 1);
  }

  db.prepare(
    "UPDATE users SET subscription = ?, sub_expires_at = ?, updated_at = ? WHERE id = ?"
  ).run(plan, expires.toISOString(), nowISO(), req.user.id);

  const user = findUserById(req.user.id);
  return res.json({
    message: `Abonnement ${plan} activé`,
    subscription: user?.subscription,
    sub_expires_at: user?.sub_expires_at,
  });
});

export default router;
