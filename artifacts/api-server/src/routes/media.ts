import { Router, type Request, type Response } from "express";
import multer from "multer";
import { existsSync, mkdirSync, createReadStream, unlinkSync } from "fs";
import { stat } from "fs/promises";
import { join } from "path";
import { spawn, spawnSync } from "child_process";
import { v4 as uuid } from "uuid";

import {
  getMediaInfo,
  convertMedia,
  cleanToolError,
  assertSafeMediaUrl,
} from "../services/ytdlp.js";
import { runConversionLimited } from "../services/conversion-limits.js";
import {
  createJob,
  getJob,
  updateJob,
  addSSEClient,
  removeSSEClient,
  sendSSEEvent,
  persistJobFile,
  jobDir,
} from "../services/job-manager.js";
import { ConvertRequestSchema, MediaInfoRequestSchema } from "@workspace/api-zod";
import { db, nowISO } from "../database/db.js";
import type { AuthRequest } from "../middleware/auth.js";
import { rateLimitMiddleware } from "../middleware/rate-limit.js";

const router = Router();

// The daily limit counts conversions only, and only when accounts are required.
const conversionLimit =
  process.env.REQUIRE_AUTH === "true" ? [rateLimitMiddleware] : [];

// Ensure temp directory
const TMP_DIR = process.env.TMP_DIR || "./tmp";
if (!existsSync(TMP_DIR)) {
  mkdirSync(TMP_DIR, { recursive: true });
}

// Multer config for file uploads
const MAX_FILE_SIZE = (parseInt(process.env.MAX_FILE_SIZE_MB || "500", 10)) * 1024 * 1024;
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, TMP_DIR);
  },
  filename: (_req, file, cb) => {
    const uniqueName = `${uuid()}-${file.originalname}`;
    cb(null, uniqueName);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE },
});

// ─── GET /api/media/info ─────────────────────────────────────────────────────

router.post("/api/media/info", async (req: Request, res: Response) => {
  try {
    const parsed = MediaInfoRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: "URL invalide",
        details: parsed.error.issues.map((i) => i.message).join("; "),
      });
    }

    const info = await getMediaInfo(parsed.data.url);
    return res.json(info);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Erreur inconnue";
    return res.status(500).json({ error: message });
  }
});

// ─── POST /api/media/convert ────────────────────────────────────────────────

router.post("/api/media/convert", ...conversionLimit, async (req: Request, res: Response) => {
  try {
    const parsed = ConvertRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: "Requête invalide",
        details: parsed.error.issues.map((i) => i.message).join("; "),
      });
    }

    const { url, format, quality } = parsed.data;
    try {
      await assertSafeMediaUrl(url);
    } catch (err) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : "URL refusée",
      });
    }
    const userId = (req as AuthRequest).user?.id;
    const job = createJob(format, quality, url, userId);

    if (userId) {
      db.prepare(
        "INSERT INTO downloads (id, user_id, url, format, quality, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).run(job.id, userId, url, format, quality, "queued", nowISO());
    }

    // Start conversion in background (don't await)
    processConversion(job.id, url, format, quality, userId).catch((err) => {
      console.error(`Job ${job.id} failed:`, err);
    });

    return res.status(201).json({
      jobId: job.id,
      status: job.status,
      message: "Conversion démarrée",
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Erreur inconnue";
    return res.status(500).json({ error: message });
  }
});

// ─── GET /api/media/progress/:jobId (SSE) ───────────────────────────────────

router.get("/api/media/progress/:jobId", (req: Request, res: Response) => {
  const { jobId } = req.params;
  const job = getJob(jobId);

  if (!job) {
    return res.status(404).json({ error: "Job non trouvé" });
  }

  // SSE headers
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });

  // Send initial state
  res.write(
    `event: info\ndata: ${JSON.stringify({ message: "Connexion établie", status: job.status, progress: job.progress })}\n\n`
  );

  const clientId = uuid();
  addSSEClient(jobId, { id: clientId, res });

  // If job is already completed, send complete event immediately
  if (job.status === "completed") {
    sendSSEEvent(jobId, "complete", {
      fileName: job.fileName,
      fileSize: job.fileSize,
      percent: 100,
    });
  } else if (job.status === "failed") {
    sendSSEEvent(jobId, "error", {
      message: job.error || "Échec de la conversion",
    });
  }

  // Cleanup on client disconnect
  req.on("close", () => {
    removeSSEClient(jobId, clientId);
  });
});

// ─── GET /api/media/download/:jobId ─────────────────────────────────────────

router.get("/api/media/download/:jobId", (req: Request, res: Response) => {
  const { jobId } = req.params;
  const job = getJob(jobId);

  if (!job) {
    return res.status(404).json({ error: "Job non trouvé" });
  }

  if (job.status !== "completed" || !job.filePath) {
    return res.status(400).json({ error: "Conversion pas encore terminée" });
  }

  if (!existsSync(job.filePath)) {
    return res.status(404).json({ error: "Fichier non trouvé" });
  }

  const fileName = job.fileName || `download.${job.format}`;
  const sanitized = fileName.replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "'");
  const encoded = encodeURIComponent(fileName).replace(/%20/g, " ");
  res.setHeader("Content-Disposition", `attachment; filename="${sanitized}"; filename*=UTF-8''${encoded}`);
  res.setHeader("Content-Type", "application/octet-stream");

  const stream = createReadStream(job.filePath);
  stream.on("error", () => {
    if (!res.headersSent) {
      res.status(500).json({ error: "Erreur de lecture du fichier" });
    } else {
      res.end();
    }
  });
  stream.pipe(res);
  // The file stays available until the job is cleaned up by the job manager,
  // so the user can play it and then download it (or download it twice).
});

// ─── POST /api/media/upload ─────────────────────────────────────────────────

router.post(
  "/api/media/upload",
  ...conversionLimit,
  upload.single("file"),
  async (req: Request, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "Aucun fichier fourni" });
      }

      const format = (req.body.format as string) || "mp4";
      const quality = (req.body.quality as string) || "best";

      // Validate format
      if (!["mp4", "mkv", "mp3", "wav"].includes(format)) {
        return res.status(400).json({ error: "Format invalide" });
      }

      const userId = (req as AuthRequest).user?.id;
      const job = createJob(format, quality, undefined, userId);
      const filePath = req.file.path;
      updateJob(job.id, { fileName: req.file.originalname });

      if (userId) {
        db.prepare(
          "INSERT INTO downloads (id, user_id, url, format, quality, file_name, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        ).run(
          job.id,
          userId,
          null,
          format,
          quality,
          req.file.originalname,
          "queued",
          nowISO()
        );
      }

      // Process local file conversion in background
      processLocalFileConversion(job.id, filePath, format, quality, userId).catch(
        (err) => {
          console.error(`Upload job ${job.id} failed:`, err);
        }
      );

      return res.status(201).json({
        jobId: job.id,
        status: job.status,
        fileName: req.file.originalname,
        message: "Fichier uploadé, conversion démarrée",
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Erreur inconnue";
      return res.status(500).json({ error: message });
    }
  }
);

// ─── Background Conversion Logic ────────────────────────────────────────────

async function processConversion(
  jobId: string,
  url: string,
  format: string,
  quality: string,
  userId?: string
): Promise<void> {
  updateJob(jobId, { status: "processing" });
  sendSSEEvent(jobId, "info", { message: "Démarrage de la conversion..." });

  try {
    const result = await runConversionLimited((signal) =>
      convertMedia({
        url,
        format,
        quality,
        signal,
        onProgress: (percent, speed, eta) => {
          updateJob(jobId, { progress: percent, speed, eta });
          sendSSEEvent(jobId, "progress", { percent, speed, eta });
        },
      })
    );

    const stats = await getFileSize(result.filePath);
    const savedPath = persistJobFile(jobId, result.filePath, result.fileName);

    updateJob(jobId, {
      status: "completed",
      progress: 100,
      fileName: result.fileName,
      filePath: savedPath,
      fileSize: stats,
    });

    markDownloadCompleted(jobId, userId, result.fileName, stats);

    sendSSEEvent(jobId, "complete", {
      fileName: result.fileName,
      fileSize: stats,
      percent: 100,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Erreur inconnue";
    updateJob(jobId, { status: "failed", error: message });
    markDownloadFailed(jobId, userId);
    sendSSEEvent(jobId, "error", { message });
  }
}

async function processLocalFileConversion(
  jobId: string,
  filePath: string,
  format: string,
  quality: string,
  userId?: string
): Promise<void> {
  updateJob(jobId, { status: "processing" });
  sendSSEEvent(jobId, "info", { message: "Conversion du fichier local..." });

  try {
    // For local files, use FFmpeg directly. The output goes straight
    // into the job folder, so it survives a restart like link jobs.
    const outputPath = join(jobDir(jobId), `converted.${format}`);
    const totalSec = getMediaDuration(filePath);

    // Determine ffmpeg arguments based on target format
    const ffmpegArgs = buildFfmpegArgs(filePath, outputPath, format);

    let ffmpegStderr = "";

    mkdirSync(jobDir(jobId), { recursive: true });

    await runConversionLimited(async (signal) => {
      await new Promise<void>((resolve, reject) => {
        const proc = spawn("ffmpeg", ffmpegArgs, {
          stdio: ["ignore", "pipe", "pipe"],
          detached: true,
        });
        const onAbort = () => {
          try {
            if (proc.pid) process.kill(-proc.pid, "SIGKILL");
          } catch {
            proc.kill("SIGKILL");
          }
        };
        signal.addEventListener("abort", onAbort, { once: true });

        proc.stderr.on("data", (data: Buffer) => {
          const text = data.toString();
          ffmpegStderr += text;
          if (ffmpegStderr.length > 20000) {
            ffmpegStderr = ffmpegStderr.slice(-20000);
          }

          // Parse progress from FFmpeg stderr
          const percent = parseFfmpegProgress(text, totalSec);
          if (percent !== null) {
            updateJob(jobId, { progress: percent });
            sendSSEEvent(jobId, "progress", { percent });
          }
        });

        proc.on("close", (code) => {
          signal.removeEventListener("abort", onAbort);
          if (code === 0) resolve();
          else reject(new Error(cleanToolError(ffmpegStderr, code)));
        });

        proc.on("error", (err) => {
          signal.removeEventListener("abort", onAbort);
          reject(err);
        });
      });
    });

    const stats = await getFileSize(outputPath);

    updateJob(jobId, {
      status: "completed",
      progress: 100,
      fileName: `converted.${format}`,
      filePath: outputPath,
      fileSize: stats,
    });

    markDownloadCompleted(jobId, userId, `converted.${format}`, stats);

    sendSSEEvent(jobId, "complete", {
      fileName: `converted.${format}`,
      fileSize: stats,
      percent: 100,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Erreur inconnue";
    updateJob(jobId, { status: "failed", error: message });
    markDownloadFailed(jobId, userId);
    sendSSEEvent(jobId, "error", { message });
  } finally {
    // The uploaded source file is not needed any more
    removeFile(filePath);
  }
}

/**
 * Read the last FFmpeg timestamp of a stderr chunk and turn it into a percent
 * of the total duration. One chunk can hold several lines, so the last
 * timestamp wins. Returns null when there is nothing useful to report.
 */
export function parseFfmpegProgress(
  text: string,
  totalSec: number
): number | null {
  if (!(totalSec > 0)) return null;

  const matches = [...text.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
  if (matches.length === 0) return null;

  const [, hours, minutes, seconds] = matches[matches.length - 1];
  const currentSec =
    parseInt(hours, 10) * 3600 +
    parseInt(minutes, 10) * 60 +
    parseFloat(seconds);

  return Math.min(99, Math.round((currentSec / totalSec) * 100));
}

/**
 * Read the duration of a media file with ffprobe (0 when unknown).
 */
function getMediaDuration(filePath: string): number {
  try {
    const result = spawnSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        filePath,
      ],
      { stdio: "pipe" }
    );
    if (result.status !== 0) return 0;
    const duration = parseFloat(result.stdout.toString().trim());
    return Number.isFinite(duration) ? duration : 0;
  } catch {
    return 0;
  }
}

function removeFile(filePath: string): void {
  try {
    unlinkSync(filePath);
  } catch {
    // already gone
  }
}

function buildFfmpegArgs(input: string, output: string, format: string): string[] {
  const args = ["-i", input];

  switch (format) {
    case "mp3":
      args.push("-vn", "-acodec", "libmp3lame", "-q:a", "2");
      break;
    case "wav":
      args.push("-vn", "-acodec", "pcm_s16le");
      break;
    case "mkv":
      args.push("-c:v", "libx264", "-preset", "medium", "-c:a", "aac");
      break;
    case "mp4":
    default:
      args.push("-c:v", "libx264", "-preset", "medium", "-c:a", "aac");
      break;
  }

  args.push("-y", output);
  return args;
}

async function getFileSize(filePath: string): Promise<number> {
  const stats = await stat(filePath);
  return stats.size;
}

// ─── Download history (only when a user is signed in) ───────────────────────

function markDownloadCompleted(
  jobId: string,
  userId: string | undefined,
  fileName: string,
  fileSize: number
): void {
  if (!userId) return;
  db.prepare(
    "UPDATE downloads SET status = ?, file_name = ?, file_size = ?, completed_at = ? WHERE id = ?"
  ).run("completed", fileName, fileSize, nowISO(), jobId);
}

function markDownloadFailed(jobId: string, userId: string | undefined): void {
  if (!userId) return;
  db.prepare(
    "UPDATE downloads SET status = ?, completed_at = ? WHERE id = ?"
  ).run("failed", nowISO(), jobId);
}

export default router;
