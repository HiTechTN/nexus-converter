import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";

/**
 * Job persistence across a server restart.
 *
 * The job manager is module state: a restart means a fresh import.
 * vite-node shares the module per test file, so this test works
 * with a fresh database file and the real manager functions:
 * save, simulate restart by clearing the in-memory map through a
 * re-import with a query string, then load again.
 */

const workDir = mkdtempSync(join(tmpdir(), "nexus-jobs-test-"));
const dbPath = join(workDir, "test.db");
const jobsDir = join(workDir, "jobs");

process.env.DB_PATH = dbPath;
process.env.JOBS_DIR = jobsDir;

interface JobRow {
  id: string;
  status: string;
  file_path: string | null;
  file_size: number | null;
  error: string | null;
  updated_at: string;
}

let db: import("better-sqlite3").Database;
let manager: typeof import("../services/job-manager.js");

beforeAll(async () => {
  const Database = (await import("better-sqlite3")).default;
  db = new Database(dbPath);
  manager = await import("../services/job-manager.js");
  manager.bindJobDb(db as never);
});

afterAll(() => {
  try {
    db.close();
  } catch {
    // already closed
  }
  rmSync(workDir, { recursive: true, force: true });
});

function rows(): JobRow[] {
  return db.prepare("SELECT * FROM jobs ORDER BY id").all() as JobRow[];
}

describe("job persistence", () => {
  it("saves jobs and files, then restores them after a restart", async () => {
    const job = manager.createJob("mp4", "best", "https://example.com/v.mp4");
    const fileName = "video.mp4";
    const source = join(workDir, "source-video.mp4");
    writeFileSync(source, "fake video bytes");

    const savedPath = manager.persistJobFile(job.id, source, fileName);
    expect(existsSync(savedPath)).toBe(true);
    expect(existsSync(source)).toBe(false); // moved, not copied

    manager.updateJob(job.id, {
      status: "completed",
      progress: 100,
      fileName,
      filePath: savedPath,
      fileSize: 16,
    });

    // A second job that stays queued (interrupted by a restart).
    const pending = manager.createJob("mp3", "best", "https://example.com/a.mp3");
    manager.updateJob(pending.id, { status: "processing", progress: 40 });

    // A completed job whose file was deleted must be dropped.
    const ghost = manager.createJob("mp4", "best", "https://example.com/g.mp4");
    const ghostSrc = join(workDir, "ghost-src.mp4");
    writeFileSync(ghostSrc, "x");
    const ghostFile = manager.persistJobFile(ghost.id, ghostSrc, "ghost.mp4");
    manager.updateJob(ghost.id, {
      status: "completed",
      progress: 100,
      fileName: "ghost.mp4",
      filePath: ghostFile,
      fileSize: 1,
    });
    rmSync(ghostFile, { force: true });

    // ─── Restart: fresh module, same database and folders ──────────
    const fresh = (await import("../services/job-manager.js" as string)) as typeof manager;
    fresh.bindJobDb(db as never);
    const result = fresh.loadPersistedJobs();

    expect(result.loaded).toBeGreaterThanOrEqual(2); // completed + interrupted
    expect(result.dropped).toBeGreaterThanOrEqual(1); // ghost, file gone

    const restored = fresh.getJob(job.id);
    expect(restored?.status).toBe("completed");
    expect(restored?.filePath).toBe(savedPath);
    expect(restored?.fileName).toBe(fileName);
    expect(restored?.fileSize).toBe(16);
    expect(existsSync(savedPath)).toBe(true);

    const interrupted = fresh.getJob(pending.id);
    expect(interrupted?.status).toBe("failed");
    expect(interrupted?.error).toContain("redémarrage");

    expect(fresh.getJob(ghost.id)).toBeUndefined();
    expect(rows().find((r) => r.id === ghost.id)).toBeUndefined();
  });

  it("removing a job deletes its row and its folder", async () => {
    const fresh = (await import("../services/job-manager.js" as string)) as typeof manager;
    const job = fresh.getJob(rows()[0].id);
    expect(job).toBeDefined();

    fresh.removeJob(job!.id);
    expect(fresh.getJob(job!.id)).toBeUndefined();
    expect(existsSync(join(jobsDir, job!.id))).toBe(false);
    expect(rows().find((r) => r.id === job!.id)).toBeUndefined();
  });

  it("drops jobs past the retention time on load", async () => {
    const fresh = (await import("../services/job-manager.js" as string)) as typeof manager;

    const old = fresh.createJob("mp4", "best", "https://example.com/old.mp4");
    const oldFile = join(workDir, "old-src.mp4");
    writeFileSync(oldFile, "old");
    const saved = fresh.persistJobFile(old.id, oldFile, "old.mp4");
    fresh.updateJob(old.id, {
      status: "completed",
      progress: 100,
      fileName: "old.mp4",
      filePath: saved,
      fileSize: 3,
    });

    // Backdate the row by 2 hours (retention is 1 hour by default).
    const past = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    db.prepare("UPDATE jobs SET updated_at = ? WHERE id = ?").run(past, old.id);

    const result = fresh.loadPersistedJobs();
    expect(result.dropped).toBeGreaterThanOrEqual(1);
    expect(rows().find((r) => r.id === old.id)).toBeUndefined();
    expect(existsSync(saved)).toBe(false);
  });
});
