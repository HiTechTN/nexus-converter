/**
 * NEXUS CONVERTER — Admin Middleware
 *
 * Vérifie que l'utilisateur connecté a le rôle admin.
 */

import { type Request, type Response, type NextFunction } from "express";

export interface AdminRequest extends Request {
  user?: { id: string; email: string; role: string };
}

export const adminMiddleware = (
  req: AdminRequest,
  res: Response,
  next: NextFunction
): void => {
  if (!req.user) {
    res.status(401).json({ error: "Authentification requise", code: "MISSING_AUTH" });
    return;
  }

  if (req.user.role !== "admin") {
    res.status(403).json({
      error: "Accès réservé aux administrateurs",
      code: "ADMIN_REQUIRED",
    });
    return;
  }

  next();
};
