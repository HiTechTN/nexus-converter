/**
 * NEXUS CONVERTER — Rate Limit Middleware
 *
 * Vérifie que l'utilisateur peut encore convertir/télécharger aujourd'hui
 * (limite 5/jour pour les gratuit, illimité pour premium et admin).
 */

import { type Request, type Response, type NextFunction } from "express";
import { canDownload, incrementDailyCount, resetDailyCountIfNeeded } from "../services/auth.js";
import { findUserById } from "../services/auth.js";

export interface RateLimitRequest extends Request {
  user?: { id: string; email: string; role: string };
}

export const rateLimitMiddleware = (
  req: RateLimitRequest,
  res: Response,
  next: NextFunction
): void => {
  if (!req.user) {
    res.status(401).json({ error: "Authentification requise", code: "MISSING_AUTH" });
    return;
  }

  const user = findUserById(req.user.id);
  if (!user) {
    res.status(404).json({ error: "Utilisateur introuvable", code: "USER_NOT_FOUND" });
    return;
  }

  const check = canDownload(user);
  if (!check.allowed) {
    res.status(429).json({
      error: check.reason,
      code: "DAILY_LIMIT_REACHED",
      limit: 5,
      used: user.daily_count,
      resetAt: user.daily_reset_at,
    });
    return;
  }

  // Increment counter for this conversion/download
  incrementDailyCount(user.id);

  // Update req.user with fresh count
  const fresh = resetDailyCountIfNeeded(user);
  req.user = {
    id: fresh.id,
    email: fresh.email,
    role: fresh.role,
  };

  next();
};
