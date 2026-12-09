import express from "express";
import cors from "cors";
import { existsSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";
import healthRouter from "./routes/health.js";
import mediaRouter from "./routes/media.js";
import toolsRouter from "./routes/tools.js";
import authRouter from "./routes/auth.js";
import userRouter from "./routes/user.js";
import adminRouter from "./routes/admin.js";
import { initDatabase, db } from "./database/db.js";
import {
  bindJobDb,
  loadPersistedJobs,
} from "./services/job-manager.js";
import { authMiddleware } from "./middleware/auth.js";
import { rateLimitMiddleware } from "./middleware/rate-limit.js";
import { adminMiddleware } from "./middleware/admin.js";

const app = express();

// ─── Database ────────────────────────────────────────────────────────────────

initDatabase();

// Saved jobs survive a restart: completed downloads stay available.
bindJobDb(db);
const restored = loadPersistedJobs();
if (restored.loaded > 0 || restored.dropped > 0) {
  console.log(
    `[jobs] ${restored.loaded} job(s) restauré(s), ${restored.dropped} supprimé(s)`
  );
}

// Frontend build served by the API (Docker / production mode).
// The path follows this file, so it works from src/ and from dist/.
const HERE = dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIST =
  process.env.FRONTEND_DIST ?? resolve(HERE, "../../media-converter/dist");
const frontendIndex = resolve(FRONTEND_DIST, "index.html");
const hasFrontend = existsSync(frontendIndex);

// ─── Middleware ──────────────────────────────────────────────────────────────

// Empty CORS_ORIGINS keeps the API open, as before.
const allowedOrigins = process.env.CORS_ORIGINS?.split(",").filter(Boolean);
app.use(
  cors({ origin: allowedOrigins?.length ? allowedOrigins : true, credentials: true })
);
app.use(express.json({ limit: "10mb" }));

// ─── Routes ─────────────────────────────────────────────────────────────────

app.use(healthRouter);
app.use("/api/auth", authRouter);
app.use("/api/user", authMiddleware, userRouter);
app.use("/api/admin", authMiddleware, adminMiddleware, adminRouter);

// Accounts are optional unless REQUIRE_AUTH=true. The progress stream and the
// download link cannot send an Authorization header, so they stay open; their
// job IDs are random and unguessable.
if (process.env.REQUIRE_AUTH === "true") {
  app.use("/api/media", (req, res, next) => {
    const isLinkable =
      req.path.startsWith("/progress/") || req.path.startsWith("/download/");
    if (isLinkable) return next();
    return authMiddleware(req, res, next);
  });
  app.use("/api/tools", authMiddleware, adminMiddleware);
}

app.use(mediaRouter);
app.use(toolsRouter);

// ─── Static frontend (SPA) ──────────────────────────────────────────────────

if (hasFrontend) {
  app.use(express.static(FRONTEND_DIST));

  // Any other GET outside /api returns index.html
  app.use((req, res, next) => {
    const isApi = req.path === "/api" || req.path.startsWith("/api/");
    if (req.method !== "GET" || isApi) {
      return next();
    }
    return res.sendFile(frontendIndex);
  });
}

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
