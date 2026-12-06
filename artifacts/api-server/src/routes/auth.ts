/**
 * NEXUS CONVERTER — Auth Routes
 *
 * POST /api/auth/register   — Créer un compte
 * POST /api/auth/login      — Se connecter
 * GET  /api/auth/me         — Profil utilisateur connecté
 * POST /api/auth/logout     — Déconnexion (côté client: supprimer le token)
 */

import { Router, type Request, type Response } from "express";
import { z } from "zod";
import {
  createUser,
  findUserByEmail,
  verifyPassword,
  signToken,
  findUserById,
  hasActiveSubscription,
} from "../services/auth.js";
import { AuthRequest, authMiddleware } from "../middleware/auth.js";

const router = Router();

// ─── Validation schemas ──────────────────────────────────────────────────────

const registerSchema = z.object({
  email: z.string().email("Email invalide"),
  password: z.string().min(6, "Le mot de passe doit contenir au moins 6 caractères"),
});

const loginSchema = z.object({
  email: z.string().email("Email invalide"),
  password: z.string(),
});

// ─── Register ────────────────────────────────────────────────────────────────

router.post("/register", async (req: Request, res: Response) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: "Données invalides",
        details: parsed.error.issues.map((i: { message: string }) => i.message).join("; "),
      });
    }

    const { email, password } = parsed.data;

    const existing = findUserByEmail(email);
    if (existing) {
      return res.status(409).json({
        error: "Cet email est déjà utilisé",
        code: "EMAIL_EXISTS",
      });
    }

    const user = createUser({ email, password });
    const token = signToken({
      userId: user.id,
      email: user.email,
      role: user.role,
    });

    return res.status(201).json({
      message: "Compte créé avec succès",
      token,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        subscription: user.subscription,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Erreur inconnue";
    return res.status(500).json({ error: message });
  }
});

// ─── Login ───────────────────────────────────────────────────────────────────

router.post("/login", async (req: Request, res: Response) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: "Données invalides",
        details: parsed.error.issues.map((i: { message: string }) => i.message).join("; "),
      });
    }

    const { email, password } = parsed.data;

    const user = findUserByEmail(email);
    if (!user) {
      return res.status(401).json({
        error: "Email ou mot de passe incorrect",
        code: "INVALID_CREDENTIALS",
      });
    }

    if (!user.password_hash) {
      return res.status(401).json({
        error: "Ce compte utilise une connexion sociale. Veuillez vous connecter avec le fournisseur associé.",
        code: "SOCIAL_ONLY",
      });
    }

    const valid = await verifyPassword(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({
        error: "Email ou mot de passe incorrect",
        code: "INVALID_CREDENTIALS",
      });
    }

    if (!user.is_active) {
      return res.status(403).json({
        error: "Compte désactivé",
        code: "ACCOUNT_DISABLED",
      });
    }

    const token = signToken({
      userId: user.id,
      email: user.email,
      role: user.role,
    });

    return res.json({
      message: "Connexion réussie",
      token,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        subscription: user.subscription,
        sub_expires_at: user.sub_expires_at,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Erreur inconnue";
    return res.status(500).json({ error: message });
  }
});

// ─── Me ──────────────────────────────────────────────────────────────────────

router.get("/me", authMiddleware, (req: AuthRequest, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: "Non authentifié", code: "UNAUTHENTICATED" });
  }

  const user = findUserById(req.user.id);
  if (!user) {
    return res.status(404).json({ error: "Utilisateur introuvable", code: "USER_NOT_FOUND" });
  }

  return res.json({
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      subscription: user.subscription,
      sub_expires_at: user.sub_expires_at,
      daily_count: user.daily_count,
      daily_reset_at: user.daily_reset_at,
      is_active: user.is_active,
      created_at: user.created_at,
      has_active_subscription: hasActiveSubscription(user),
    },
  });
});

export default router;
