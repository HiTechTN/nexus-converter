import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { mkdtempSync, rmSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { spawnSync } from "child_process";

const UPLOAD_TMP_DIR = mkdtempSync(join(tmpdir(), "nexus-upload-tmp-"));
process.env.TMP_DIR = UPLOAD_TMP_DIR;

const appPromise = import("../app.js");
const mediaPromise = import("../routes/media.js");

afterAll(() => {
  rmSync(UPLOAD_TMP_DIR, { recursive: true, force: true });
});

// ─── Percent parsing (pure logic) ───────────────────────────────────────────

describe("parseFfmpegProgress", () => {
  it("turns an FFmpeg timestamp into a percent", async () => {
    const { parseFfmpegProgress } = await mediaPromise;

    expect(parseFfmpegProgress("size=10kB time=00:00:02.50 bitrate=30kbits/s", 10)).toBe(25);
    expect(parseFfmpegProgress("size=10kB time=00:01:00.00 bitrate=30kbits/s", 120)).toBe(50);
  });

  it("keeps the last timestamp of a chunk", async () => {
    const { parseFfmpegProgress } = await mediaPromise;
    const chunk = "time=00:00:01.00 bitrate=1k\nframe=10 time=00:00:08.00 bitrate=1k";

    expect(parseFfmpegProgress(chunk, 10)).toBe(80);
  });

  it("stops at 99 percent", async () => {
    const { parseFfmpegProgress } = await mediaPromise;

    expect(parseFfmpegProgress("time=00:00:10.00", 10)).toBe(99);
  });

  it("returns null when there is no usable value", async () => {
    const { parseFfmpegProgress } = await mediaPromise;

    expect(parseFfmpegProgress("no progress here", 10)).toBeNull();
    expect(parseFfmpegProgress("time=00:00:05.00", 0)).toBeNull();
  });
});

// ─── Upload progress (real FFmpeg) ──────────────────────────────────────────

const ffmpegAvailable =
  spawnSync("ffmpeg", ["-version"], { stdio: "pipe" }).status === 0;

describe.skipIf(!ffmpegAvailable)("Local upload progress", () => {
  let workDir: string;
  let inputPath: string;

  beforeAll(() => {
    workDir = mkdtempSync(join(tmpdir(), "nexus-upload-src-"));
    inputPath = join(workDir, "source.mp4");
    const result = spawnSync(
      "ffmpeg",
      [
        "-f", "lavfi",
        "-i", "testsrc=size=640x480:rate=25:duration=20",
        "-f", "lavfi",
        "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
        "-shortest",
        "-c:v", "libx264",
        "-preset", "ultrafast",
        "-pix_fmt", "yuv420p",
        "-c:a", "aac",
        "-y", inputPath,
      ],
      { stdio: "pipe" }
    );
    expect(result.status).toBe(0);
  }, 60000);

  afterAll(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  it("reports intermediate percentages before the upload finishes", async () => {
    const app = (await appPromise).default;
    const { getJob } = await import("../services/job-manager.js");

    const upload = await request(app)
      .post("/api/media/upload")
      .attach("file", inputPath)
      .field("format", "mp4")
      .field("quality", "best");

    expect(upload.status).toBe(201);
    const jobId = upload.body.jobId as string;
    expect(jobId).toBeDefined();

    const seen: number[] = [];
    const deadline = Date.now() + 60000;
    let status = "queued";

    while (Date.now() < deadline) {
      const job = getJob(jobId);
      if (job) {
        status = job.status;
        seen.push(job.progress);
        if (job.status === "completed" || job.status === "failed") break;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }

    expect(status).toBe("completed");
    expect(getJob(jobId)?.progress).toBe(100);

    const intermediate = seen.filter((percent) => percent > 0 && percent < 100);
    expect(intermediate.length).toBeGreaterThan(0);
    expect(Math.max(...intermediate)).toBeLessThanOrEqual(99);
  }, 90000);
});
