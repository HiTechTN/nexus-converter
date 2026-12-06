import express from "express";
import cors from "cors";
import healthRouter from "./routes/health.js";
import mediaRouter from "./routes/media.js";
import authRouter from "./routes/auth.js";
import userRouter from "./routes/user.js";
import adminRouter from "./routes/admin.js";
import { initDatabase } from "./database/db.js";
import { authMiddleware } from "./middleware/auth.js";
import { rateLimitMiddleware } from "./middleware/rate-limit.js";
import { adminMiddleware } from "./middleware/admin.js";

const app = express();

// ─── Database ────────────────────────────────────────────────────────────────

initDatabase();

// ─── Middleware ──────────────────────────────────────────────────────────────

const allowedOrigins = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(",")
  : ["http://localhost:5173", "http://localhost:3000"];

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error("Not allowed by CORS"));
      }
    },
    credentials: true,
  })
);
app.use(express.json({ limit: "10mb" }));

// ─── Routes publiques (Health + Auth) ───────────────────────────────────────

app.use(healthRouter);
app.use("/api/auth", authRouter);

// ─── Routes protégées (Auth requise) ────────────────────────────────────────

app.use("/api/user", authMiddleware, userRouter);

// ─── Routes Admin (Auth + Admin) ────────────────────────────────────────────

app.use("/api/admin", authMiddleware, adminMiddleware, adminRouter);

// ─── Routes Media (Auth + Rate limit 5/jour pour gratuit) ───────────────────

app.use("/api/media", authMiddleware, rateLimitMiddleware, mediaRouter);

// ─── 404 Handler ─────────────────────────────────────────────────────────────

app.use((_req, res) => {
  res.status(404).json({ error: "Route non trouvée" });
});

// ─── Error Handler ───────────────────────────────────────────────────────────

app.use(
  (
    err: Error,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    console.error("Unhandled error:", err);
    res.status(500).json({ error: "Erreur interne du serveur" });
  }
);

export default app;
