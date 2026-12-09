import { type Job, type JobStatus, type SSEClient } from "../types/job.js";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  unlinkSync,
} from "fs";
import { basename, dirname, join, resolve } from "path";
import { tmpdir } from "os";
import { v4 as uuid } from "uuid";

/**
 * Job storage.
 *
 * Jobs and their files must survive a server restart, so both live
 * on disk:
 *
 * - One row per job in the `jobs` table, next to the `downloads`
 *   history. The table is created here, so no schema change is
 *   needed. Anonymous jobs (no account) are saved too.
 * - Output files in JOBS_DIR (default: `jobs` folder next to the
 *   database). The old temp folders are not used for new files.
 * - Uploaded source files stay in TMP_DIR until the conversion
 *   ends, as before. They are not saved.
 *
 * On startup, loadPersistedJobs() reads the table. Completed jobs
 * with a file on disk stay downloadable. Running jobs become
 * failed: their work stopped with the old process and cannot
 * resume. Old finished jobs, completed jobs whose file is gone,
 * and folders with no row are deleted.
 *
 * Finished jobs (and their files) are kept for JOB_RETENTION_HOURS
 * (default 1) after the last update, then removed by the periodic
 * cleanup, as before.
 */

/** Minimal database surface, so this file does not import db.ts. */
export interface JobDatabase {
  prepare(sql: string): {
    run(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
  };
  exec(sql: string): unknown;
}

export const JOBS_DIR =
  process.env.JOBS_DIR ||
  join(dirname(process.env.DB_PATH || "./data/nexus.db"), "jobs");

function readPositiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(raw ?? "", 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/** How long a finished job stays downloadable after its last update. */
export const JOB_RETENTION_MS =
  readPositiveInt(process.env.JOB_RETENTION_HOURS, 1) * 60 * 60 * 1000;

interface JobRow {
  id: string;
  user_id: string | null;
  status: string;
  url: string | null;
  format: string;
  quality: string;
  file_name: string | null;
  file_path: string | null;
  file_size: number | null;
  error: string | null;
  progress: number;
  speed: string | null;
  eta: number | null;
  created_at: string;
  updated_at: string;
}

const jobs = new Map<string, Job>();
const sseClients = new Map<string, Set<SSEClient>>();
let jobDb: JobDatabase | undefined;

/** Absolute path of a job folder, or of a file inside it. */
export function jobDir(jobId: string): string {
  return resolve(JOBS_DIR, jobId);
}

export function jobFilePath(jobId: string, fileName: string): string {
  return join(jobDir(jobId), fileName);
}

// ─── Persistence ─────────────────────────────────────────────────────────────

function ensureJobsTable(db: JobDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS jobs (
      id          TEXT PRIMARY KEY,
      user_id     TEXT,
      status      TEXT NOT NULL,
      url         TEXT,
      format      TEXT NOT NULL,
      quality     TEXT NOT NULL,
      file_name   TEXT,
      file_path   TEXT,
      file_size   INTEGER,
      error       TEXT,
      progress    REAL NOT NULL DEFAULT 0,
      speed       TEXT,
      eta         REAL,
      created_at  TEXT NOT NULL,
      updated_at  TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_jobs_updated_at ON jobs(updated_at);
  `);
}

/** Link the database. Call once at startup, before serving jobs. */
export function bindJobDb(db: JobDatabase): void {
  jobDb = db;
  ensureJobsTable(db);
}

function rowToJob(row: JobRow): Job {
  return {
    id: row.id,
    userId: row.user_id ?? undefined,
    status: row.status as JobStatus,
    url: row.url ?? undefined,
    format: row.format,
    quality: row.quality,
    fileName: row.file_name ?? undefined,
    filePath: row.file_path ?? undefined,
    fileSize: row.file_size ?? undefined,
    error: row.error ?? undefined,
    progress: row.progress,
    speed: row.speed ?? undefined,
    eta: row.eta ?? undefined,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

function saveJob(job: Job): void {
  if (!jobDb) return;
  jobDb
    .prepare(
      `INSERT INTO jobs (id, user_id, status, url, format, quality, file_name, file_path, file_size, error, progress, speed, eta, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         status = excluded.status, file_name = excluded.file_name,
         file_path = excluded.file_path, file_size = excluded.file_size,
         error = excluded.error, progress = excluded.progress,
         speed = excluded.speed, eta = excluded.eta,
         updated_at = excluded.updated_at`
    )
    .run(
      job.id,
      job.userId ?? null,
      job.status,
      job.url ?? null,
      job.format,
      job.quality,
      job.fileName ?? null,
      job.filePath ?? null,
      job.fileSize ?? null,
      job.error ?? null,
      job.progress,
      job.speed ?? null,
      job.eta ?? null,
      job.createdAt.toISOString(),
      job.updatedAt.toISOString()
    );
}

function deleteJobRow(jobId: string): void {
  if (!jobDb) return;
  jobDb.prepare("DELETE FROM jobs WHERE id = ?").run(jobId);
}

function removeJobFolder(jobId: string): void {
  try {
    rmSync(jobDir(jobId), { recursive: true, force: true });
  } catch {
    // already gone
  }
}

/**
 * Move a finished output file into the job folder and return its
 * final path. The source is deleted. On failure the source path
 * is returned unchanged, so the download still works.
 */
export function persistJobFile(
  jobId: string,
  sourcePath: string,
  fileName: string
): string {
  const target = jobFilePath(jobId, fileName);
  if (resolve(sourcePath) === target) return target;
  try {
    mkdirSync(jobDir(jobId), { recursive: true });
    try {
      renameSync(sourcePath, target);
    } catch {
      // Different file systems: copy, then remove the source.
      copyFileSync(sourcePath, target);
      try {
        unlinkSync(sourcePath);
      } catch {
        // source stays; the copy is the saved file
      }
    }
    // Remove the now empty yt-dlp temp folder, when there is one.
    const sourceDir = dirname(sourcePath);
    if (
      sourceDir.startsWith(tmpdir()) &&
      basename(sourceDir).startsWith("nexus-converter-")
    ) {
      try {
        rmdirSync(sourceDir);
      } catch {
        // not empty or already gone
      }
    }
    return target;
  } catch {
    return sourcePath;
  }
}

/**
 * Load saved jobs into memory. Call once at startup, after the
 * database is ready and bindJobDb() was called.
 *
 * - Completed jobs with their file present stay downloadable.
 * - Failed jobs stay failed, unless they are too old.
 * - Queued or processing jobs become failed (the work stopped).
 * - Completed jobs without a file, and jobs older than the
 *   retention time, are deleted with their folder.
 * - Folders with no row are removed.
 */
export function loadPersistedJobs(): { loaded: number; dropped: number } {
  if (!jobDb) return { loaded: 0, dropped: 0 };
  mkdirSync(JOBS_DIR, { recursive: true });

  const rows = jobDb.prepare("SELECT * FROM jobs").all() as JobRow[];
  const cutoff = Date.now() - JOB_RETENTION_MS;
  let loaded = 0;
  let dropped = 0;

  for (const row of rows) {
    const updatedMs = new Date(row.updated_at).getTime();
    const expired = Number.isFinite(updatedMs) && updatedMs < cutoff;

    if (row.status === "completed") {
      const hasFile =
        row.file_path !== null &&
        row.file_path !== "" &&
        existsSync(row.file_path) &&
        statSync(row.file_path).isFile();
      if (!hasFile || expired) {
        deleteJobRow(row.id);
        removeJobFolder(row.id);
        jobs.delete(row.id);
        sseClients.delete(row.id);
        dropped += 1;
        continue;
      }
    } else if (row.status === "failed") {
      if (expired) {
        deleteJobRow(row.id);
        removeJobFolder(row.id);
        jobs.delete(row.id);
        sseClients.delete(row.id);
        dropped += 1;
        continue;
      }
    } else {
      // Queued or processing at shutdown: the work will not resume.
      if (expired) {
        deleteJobRow(row.id);
        removeJobFolder(row.id);
        jobs.delete(row.id);
        sseClients.delete(row.id);
        dropped += 1;
        continue;
      }
      const job = rowToJob(row);
      job.status = "failed";
      job.error = "Conversion interrompue par un redémarrage du serveur.";
      job.progress = 0;
      saveJob(job);
    }

    const job = rowToJob(row);
    if (job.status === "queued" || job.status === "processing") {
      job.status = "failed";
      job.error = "Conversion interrompue par un redémarrage du serveur.";
      job.progress = 0;
    }
    jobs.set(job.id, job);
    sseClients.set(job.id, new Set());
    loaded += 1;
  }

  // Folders with no row (the write stopped mid-step) are removed.
  try {
    for (const entry of readdirSync(JOBS_DIR)) {
      if (!jobs.has(entry)) removeJobFolder(entry);
    }
  } catch {
    // folder missing or unreadable: nothing to prune
  }

  return { loaded, dropped };
}

// ─── Jobs ────────────────────────────────────────────────────────────────────

export function createJob(
  format: string,
  quality: string,
  url?: string,
  userId?: string
): Job {
  const job: Job = {
    id: uuid(),
    userId,
    status: "queued",
    url,
    format,
    quality,
    progress: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  jobs.set(job.id, job);
  sseClients.set(job.id, new Set());
  saveJob(job);
  return job;
}

export function getJob(jobId: string): Job | undefined {
  return jobs.get(jobId);
}

export function updateJob(
  jobId: string,
  updates: Partial<Omit<Job, "id" | "createdAt">>
): Job | undefined {
  const job = jobs.get(jobId);
  if (!job) return undefined;
  Object.assign(job, updates, { updatedAt: new Date() });
  saveJob(job);
  return job;
}

export function removeJob(jobId: string): void {
  const job = jobs.get(jobId);
  if (job?.filePath) {
    deleteJobFile(job.filePath);
  }
  removeJobFolder(jobId);
  jobs.delete(jobId);
  sseClients.delete(jobId);
  deleteJobRow(jobId);
}

/**
 * Delete a job output file. Also remove the private temp directory
 * that yt-dlp uses, when the file lives in one, and the job folder
 * when the file lives in JOBS_DIR.
 */
export function deleteJobFile(filePath: string): void {
  try {
    unlinkSync(filePath);
  } catch {
    // already gone
  }

  const dir = resolve(dirname(filePath));
  const jobsRoot = resolve(JOBS_DIR);
  if (dir === jobsRoot || dir.startsWith(jobsRoot + "/")) {
    try {
      rmdirSync(dir);
    } catch {
      // not empty or already gone
    }
    return;
  }

  if (
    dir.startsWith(tmpdir()) &&
    basename(dir).startsWith("nexus-converter-")
  ) {
    try {
      rmdirSync(dir);
    } catch {
      // not empty or already gone
    }
  }
}

// ─── SSE ─────────────────────────────────────────────────────────────────────

export function addSSEClient(jobId: string, client: SSEClient): void {
  const clients = sseClients.get(jobId);
  if (clients) {
    clients.add(client);
  }
}

export function removeSSEClient(jobId: string, clientId: string): void {
  const clients = sseClients.get(jobId);
  if (clients) {
    for (const c of clients) {
      if (c.id === clientId) {
        clients.delete(c);
        break;
      }
    }
    if (clients.size === 0) {
      sseClients.delete(jobId);
    }
  }
}

export function sendSSEEvent(
  jobId: string,
  event: string,
  data: Record<string, unknown>
): void {
  const clients = sseClients.get(jobId);
  if (!clients) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of clients) {
    try {
      client.res.write(payload);
    } catch {
      clients.delete(client);
    }
  }
}

// Cleanup finished jobs after the retention time (checked every 10 minutes).
setInterval(() => {
  const now = Date.now();
  for (const [id, job] of [...jobs]) {
    if (job.status === "processing" || job.status === "queued") continue;
    if (now - job.updatedAt.getTime() > JOB_RETENTION_MS) {
      removeJob(id);
    }
  }
}, 10 * 60 * 1000).unref();
