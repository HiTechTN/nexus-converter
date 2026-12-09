/**
 * NEXUS CONVERTER — Auth Middleware
 *
 * Vérifie le JWT Bearer token et attache l'utilisateur à req.user.
 */

import { type Request, type Response, type NextFunction } from "express";
import { verifyToken } from "../services/auth.js";
import { findUserById } from "../services/auth.js";

export interface AuthRequest extends Request {
  user?: {
    id: string;
    email: string;
    role: string;
  };
}

export const authMiddleware = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): void => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({
      error: "Authentification requise",
      code: "MISSING_TOKEN",
    });
    return;
  }

  const token = authHeader.slice(7);
  const payload = verifyToken(token);

  if (!payload) {
    res.status(401).json({
      error: "Token invalide ou expiré",
      code: "INVALID_TOKEN",
    });
    return;
  }

  const user = findUserById(payload.userId);
  if (!user || !user.is_active) {
    res.status(401).json({
      error: "Utilisateur introuvable ou désactivé",
      code: "USER_NOT_FOUND",
    });
    return;
  }

  req.user = {
    id: user.id,
    email: user.email,
    role: user.role,
  };

  next();
};
