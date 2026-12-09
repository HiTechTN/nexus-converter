import { describe, it, expect, vi } from "vitest";
import request from "supertest";
import type { Readable } from "stream";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import app from "../app.js";
import { createJob, getJob, updateJob } from "../services/job-manager.js";

// ─── Mock external services ─────────────────────────────────────────────────

vi.mock("../services/ytdlp.js", () => ({
  assertSafeMediaUrl: vi.fn(async () => {}),
  checkYtDlp: vi.fn(() => true),
  getYtDlpDiagnostics: vi.fn(() => ({
    version: "2026.12.06",
    jsRuntime: true,
    remoteComponents: true,
    warnings: [],
  })),
  getMediaInfo: vi.fn(async (url: string) => ({
    title: "Test Video",
    url,
    duration: 213,
    thumbnail: "https://example.com/thumb.jpg",
    formats: [
      {
        format_id: "137",
        ext: "mp4",
        resolution: "1920x1080",
        filesize: 102400000,
        format_note: "1080p",
        vcodec: "avc1",
        acodec: "mp4a",
        fps: 30,
      },
      {
        format_id: "140",
        ext: "m4a",
        resolution: undefined,
        filesize: 5120000,
        format_note: "128k",
        vcodec: "none",
        acodec: "mp4a",
        fps: undefined,
      },
    ],
    webpage_url: url,
  })),
  convertMedia: vi.fn(async (options: { format: string }) => ({
    filePath: `/tmp/test-output.${options.format}`,
    fileName: `Test Video.${options.format}`,
  })),
}));

vi.mock("../services/ffmpeg.js", () => ({
  checkFfmpeg: vi.fn(() => true),
  getFfmpegVersion: vi.fn(() => "ffmpeg version 6.0"),
}));

vi.mock("../services/tools-update.js", () => ({
  isToolsUpdateRunning: vi.fn(() => false),
  updateTools: vi.fn(async () => [
    {
      tool: "yt-dlp",
      ok: true,
      message: "yt-dlp 2026.12.06",
    },
    {
      tool: "deno",
      ok: false,
      message: "Deno n'est pas installé.",
    },
  ]),
}));

// ─── Tests ──────────────────────────────────────────────────────────────────

describe("API Routes (E2E)", () => {
  // ─── Health ───────────────────────────────────────────────────────────────

  describe("GET /api/healthz", () => {
    it("returns healthy status with all checks", async () => {
      const res = await request(app).get("/api/healthz");

      expect(res.status).toBe(200);
      expect(res.body.status).toBe("ok");
      expect(res.body.checks).toEqual({
        "yt-dlp": true,
        ffmpeg: true,
        tmp_dir: true,
      });
      expect(res.body.version).toBeDefined();
      expect(res.body.uptime).toBeGreaterThan(0);
      expect(res.body.timestamp).toBeDefined();
    });

    it("reports the yt-dlp version and the Deno runtime", async () => {
      const res = await request(app).get("/api/healthz");

      expect(res.body.youtube).toEqual({
        version: "2026.12.06",
        jsRuntime: true,
        remoteComponents: true,
        warnings: [],
      });
    });

    it("marks the server degraded and lists the reason when Deno is missing", async () => {
      const { getYtDlpDiagnostics } = await import("../services/ytdlp.js");
      vi.mocked(getYtDlpDiagnostics).mockReturnValueOnce({
        version: "2026.12.06",
        jsRuntime: false,
        remoteComponents: true,
        warnings: [
          {
            code: "deno-missing",
            message: "Deno manque : YouTube donne moins de formats.",
            command: "curl -fsSL https://deno.land/install.sh | sh -s -- -y",
          },
        ],
      });

      const res = await request(app).get("/api/healthz");

      expect(res.body.status).toBe("degraded");
      expect(res.body.youtube.warnings).toHaveLength(1);
      expect(res.body.youtube.warnings[0].code).toBe("deno-missing");
    });

    it("shows a missing Deno runtime in the health payload", async () => {
      const { getYtDlpDiagnostics } = await import("../services/ytdlp.js");
      vi.mocked(getYtDlpDiagnostics).mockReturnValueOnce({
        version: "2026.12.06",
        jsRuntime: false,
        remoteComponents: true,
        warnings: [],
      });

      const res = await request(app).get("/api/healthz");

      expect(res.body.youtube.jsRuntime).toBe(false);
    });
  });

  // ─── Tool updates ─────────────────────────────────────────────────────────

  describe("POST /api/tools/update", () => {
    it("returns one result per tool and the new diagnostics", async () => {
      const res = await request(app).post("/api/tools/update");

      expect(res.status).toBe(200);
      expect(res.body.results).toHaveLength(2);
      expect(res.body.results[0]).toMatchObject({ tool: "yt-dlp", ok: true });
      expect(res.body.youtube.version).toBe("2026.12.06");
    });

    it("refuses a second update while one is running", async () => {
      const { isToolsUpdateRunning } = await import(
        "../services/tools-update.js"
      );
      vi.mocked(isToolsUpdateRunning).mockReturnValueOnce(true);

      const res = await request(app).post("/api/tools/update");

      expect(res.status).toBe(409);
      expect(res.body.error).toBeDefined();
    });
  });

  // ─── Media Info ───────────────────────────────────────────────────────────

  describe("POST /api/media/info", () => {
    it("returns media info for a valid URL", async () => {
      const res = await request(app)
        .post("/api/media/info")
        .send({ url: "https://www.youtube.com/watch?v=test123" });

      expect(res.status).toBe(200);
      expect(res.body.title).toBe("Test Video");
      expect(res.body.duration).toBe(213);
      expect(res.body.formats).toHaveLength(2);
      expect(res.body.formats[0].format_id).toBe("137");
    });

    it("returns 400 for missing URL", async () => {
      const res = await request(app)
        .post("/api/media/info")
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.error).toBeDefined();
    });

    it("returns 400 for invalid URL format", async () => {
      const res = await request(app)
        .post("/api/media/info")
        .send({ url: "not-a-url" });

      expect(res.status).toBe(400);
      expect(res.body.error).toBeDefined();
    });
  });

  // ─── Convert ──────────────────────────────────────────────────────────────

  describe("POST /api/media/convert", () => {
    it("starts a conversion job and returns 201", async () => {
      const res = await request(app)
        .post("/api/media/convert")
        .send({
          url: "https://www.youtube.com/watch?v=test123",
          format: "mp4",
          quality: "best",
        });

      expect(res.status).toBe(201);
      expect(res.body.jobId).toBeDefined();
      expect(["queued", "processing"]).toContain(res.body.status);
      expect(res.body.message).toBeDefined();
    });

    it("returns 400 for missing required fields", async () => {
      const res = await request(app)
        .post("/api/media/convert")
        .send({ url: "https://example.com" });

      expect(res.status).toBe(400);
      expect(res.body.error).toBeDefined();
    });

    it("returns 400 for invalid format", async () => {
      const res = await request(app)
        .post("/api/media/convert")
        .send({
          url: "https://www.youtube.com/watch?v=test123",
          format: "avi",
          quality: "best",
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBeDefined();
    });
  });

  // ─── SSE Progress ─────────────────────────────────────────────────────────

  describe("GET /api/media/progress/:jobId", () => {
    it("returns 404 for non-existent job", async () => {
      const res = await request(app)
        .get("/api/media/progress/non-existent-id");

      expect(res.status).toBe(404);
      expect(res.body.error).toBe("Job non trouvé");
    });

    it("returns SSE stream for existing job", async () => {
      const job = createJob("mp4", "best", "https://example.com");

      const res = await request(app)
        .get(`/api/media/progress/${job.id}`)
        .buffer(false)
        .parse((res, callback) => {
          const stream = res as unknown as Readable;
          let data = "";
          stream.on("data", (chunk: Buffer) => {
            data += chunk.toString();
            stream.destroy();
          });
          stream.on("end", () => callback(null, data));
        });

      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toContain("text/event-stream");
    });

    it("sends complete event for completed job", async () => {
      const job = createJob("mp4", "best", "https://example.com");
      updateJob(job.id, {
        status: "completed",
        progress: 100,
        fileName: "test.mp4",
        fileSize: 1024000,
      });

      const res = await request(app)
        .get(`/api/media/progress/${job.id}`)
        .buffer(false)
        .parse((res, callback) => {
          const stream = res as unknown as Readable;
          let data = "";
          stream.on("data", (chunk: Buffer) => {
            data += chunk.toString();
            stream.destroy();
          });
          stream.on("end", () => callback(null, data));
        });

      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toContain("text/event-stream");
    });
  });

  // ─── Download ─────────────────────────────────────────────────────────────

  describe("GET /api/media/download/:jobId", () => {
    it("returns 404 for non-existent job", async () => {
      const res = await request(app)
        .get("/api/media/download/non-existent-id");

      expect(res.status).toBe(404);
      expect(res.body.error).toBe("Job non trouvé");
    });

    it("returns 400 for incomplete job", async () => {
      const job = createJob("mp4", "best", "https://example.com");

      const res = await request(app)
        .get(`/api/media/download/${job.id}`);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Conversion pas encore terminée");
    });

    it("returns 404 for completed job with missing file", async () => {
      const job = createJob("mp4", "best", "https://example.com");
      updateJob(job.id, {
        status: "completed",
        progress: 100,
        fileName: "test.mp4",
        filePath: "/tmp/nonexistent-file.mp4",
      });

      const res = await request(app)
        .get(`/api/media/download/${job.id}`);

      expect(res.status).toBe(404);
      expect(res.body.error).toBe("Fichier non trouvé");
    });

    it("serves the same completed job twice and keeps the file", async () => {
      const dir = mkdtempSync(join(tmpdir(), "nexus-download-"));
      const filePath = join(dir, "output.mp4");
      const content = Buffer.alloc(2048, 7);
      writeFileSync(filePath, content);

      const job = createJob("mp4", "best", "https://example.com");
      updateJob(job.id, {
        status: "completed",
        progress: 100,
        fileName: "output.mp4",
        filePath,
        fileSize: content.length,
      });

      const readBinary = (res: any, callback: any) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => callback(null, Buffer.concat(chunks)));
      };

      const first = await request(app)
        .get(`/api/media/download/${job.id}`)
        .buffer(true)
        .parse(readBinary);
      const second = await request(app)
        .get(`/api/media/download/${job.id}`)
        .buffer(true)
        .parse(readBinary);

      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
      expect(first.headers["content-disposition"]).toContain("output.mp4");
      expect(first.body.length).toBe(content.length);
      expect(second.body.length).toBe(content.length);
      expect(Buffer.compare(second.body, content)).toBe(0);
      expect(existsSync(filePath)).toBe(true);

      rmSync(dir, { recursive: true, force: true });
    });
  });

  // ─── 404 Handler ──────────────────────────────────────────────────────────

  describe("Unknown routes", () => {
    it("returns 404 for unknown routes", async () => {
      const res = await request(app)
        .get("/api/nonexistent");

      expect(res.status).toBe(404);
      expect(res.body.error).toBe("Route non trouvée");
    });
  });

  // ─── Upload ───────────────────────────────────────────────────────────────

  describe("POST /api/media/upload", () => {
    it("returns 400 when no file is provided", async () => {
      const res = await request(app)
        .post("/api/media/upload");

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Aucun fichier fourni");
    });
  });
});
