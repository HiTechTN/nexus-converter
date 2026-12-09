import { Router, type Request, type Response } from "express";
import { getYtDlpDiagnostics } from "../services/ytdlp.js";
import {
  isToolsUpdateRunning,
  updateTools,
} from "../services/tools-update.js";

const router = Router();

/**
 * Update yt-dlp and Deno. Called by the UI button, so the user does not have
 * to copy commands from the server logs.
 */
router.post("/api/tools/update", async (_req: Request, res: Response) => {
  if (isToolsUpdateRunning()) {
    return res.status(409).json({ error: "Une mise à jour est déjà en cours." });
  }

  try {
    const results = await updateTools();
    res.json({ results, youtube: getYtDlpDiagnostics() });
  } catch (err) {
    console.error("Tool update failed:", err);
    res.status(500).json({ error: "La mise à jour des outils a échoué." });
  }
});

export default router;
