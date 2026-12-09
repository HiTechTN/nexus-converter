import express from "express";
import cors from "cors";
import { existsSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";
import healthRouter from "./routes/health.js";
import mediaRouter from "./routes/media.js";
import toolsRouter from "./routes/tools.js";

const app = express();

// Frontend build served by the API (Docker / production mode).
// The path follows this file, so it works from src/ and from dist/.
const HERE = dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIST =
  process.env.FRONTEND_DIST ?? resolve(HERE, "../../media-converter/dist");
const frontendIndex = resolve(FRONTEND_DIST, "index.html");
const hasFrontend = existsSync(frontendIndex);

// ─── Middleware ──────────────────────────────────────────────────────────────

app.use(cors());
app.use(express.json({ limit: "10mb" }));

// ─── Routes ─────────────────────────────────────────────────────────────────

app.use(healthRouter);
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
