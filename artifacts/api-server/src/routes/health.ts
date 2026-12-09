import { Router, type Request, type Response } from "express";
import { checkYtDlp, getYtDlpDiagnostics } from "../services/ytdlp.js";
import { checkFfmpeg, getFfmpegVersion } from "../services/ffmpeg.js";
import {
  conversionLimits,
  getRunningConversionCount,
  getWaitingConversionCount,
} from "../services/conversion-limits.js";
import { existsSync, mkdirSync, readFileSync } from "fs";

// dist/routes/health.js and src/routes/health.ts both sit two levels below the package.
const pkg = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8")
) as { version?: string };

const router = Router();

router.get("/api/healthz", (_req: Request, res: Response) => {
  const ytDlpOk = checkYtDlp();
  const ffmpegOk = checkFfmpeg();

  // Ensure tmp dir exists
  const tmpDir = process.env.TMP_DIR || "./tmp";
  if (!existsSync(tmpDir)) {
    try {
      mkdirSync(tmpDir, { recursive: true });
    } catch {
      // ignore
    }
  }
  const tmpDirOk = existsSync(tmpDir);

  const youtube = getYtDlpDiagnostics();
  const allOk =
    ytDlpOk && ffmpegOk && tmpDirOk && (youtube.warnings?.length ?? 0) === 0;

  res.json({
    status: allOk ? "ok" : "degraded",
    timestamp: new Date().toISOString(),
    version: pkg.version ?? "unknown",
    uptime: process.uptime(),
    authRequired: process.env.REQUIRE_AUTH === "true",
    checks: {
      "yt-dlp": ytDlpOk,
      ffmpeg: ffmpegOk,
      tmp_dir: tmpDirOk,
    },
    conversions: {
      timeoutSeconds: conversionLimits.timeoutSeconds,
      maxConcurrent: conversionLimits.maxConcurrent,
      running: getRunningConversionCount(),
      waiting: getWaitingConversionCount(),
    },
    // Why YouTube may offer fewer formats
    youtube,
  });
});

export default router;
