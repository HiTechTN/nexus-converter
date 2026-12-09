import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";

// The frontend build is resolved when app.ts is imported, so these tests set
// FRONTEND_DIST and load a fresh copy of the app.
vi.mock("../services/ytdlp.js", () => ({
  checkYtDlp: vi.fn(() => true),
  getMediaInfo: vi.fn(),
  convertMedia: vi.fn(),
  assertSafeMediaUrl: vi.fn(async () => {}),
  cleanToolError: vi.fn((stderr: string) => stderr),
}));

vi.mock("../services/ffmpeg.js", () => ({
  checkFfmpeg: vi.fn(() => true),
  getFfmpegVersion: vi.fn(() => "ffmpeg version 6.0"),
  setFfmpegPath: vi.fn(),
}));

const INDEX_HTML = "<!doctype html><html><head><title>Nexus</title></head><body>app</body></html>";

describe("Static frontend with SPA fallback", () => {
  let distDir: string;
  let tmpDir: string;
  let app: Express;
  let previousDist: string | undefined;
  let previousTmp: string | undefined;

  beforeAll(async () => {
    distDir = mkdtempSync(join(tmpdir(), "nexus-frontend-"));
    tmpDir = mkdtempSync(join(tmpdir(), "nexus-tmp-"));
    mkdirSync(join(distDir, "assets"));
    writeFileSync(join(distDir, "index.html"), INDEX_HTML);
    writeFileSync(join(distDir, "assets", "app.js"), "console.log('app');");

    previousDist = process.env.FRONTEND_DIST;
    previousTmp = process.env.TMP_DIR;
    process.env.FRONTEND_DIST = distDir;
    process.env.TMP_DIR = tmpDir;

    vi.resetModules();
    app = (await import("../app.js")).default;
  });

  afterAll(() => {
    if (previousDist === undefined) delete process.env.FRONTEND_DIST;
    else process.env.FRONTEND_DIST = previousDist;

    if (previousTmp === undefined) delete process.env.TMP_DIR;
    else process.env.TMP_DIR = previousTmp;

    rmSync(distDir, { recursive: true, force: true });
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("serves index.html at the root", async () => {
    const res = await request(app).get("/");

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/html");
    expect(res.text).toContain("<title>Nexus</title>");
  });

  it("serves build assets", async () => {
    const res = await request(app).get("/assets/app.js");

    expect(res.status).toBe(200);
    expect(res.text).toContain("console.log('app')");
  });

  it("returns index.html for an unknown frontend route", async () => {
    const res = await request(app).get("/history/42");

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/html");
    expect(res.text).toContain("<title>Nexus</title>");
  });

  it("keeps the JSON 404 for unknown API routes", async () => {
    const res = await request(app).get("/api/does-not-exist");

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Route non trouvée");
    expect(res.text).not.toContain("<title>Nexus</title>");
  });

  it("does not send index.html for the bare /api path", async () => {
    const res = await request(app).get("/api");

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Route non trouvée");
  });

  it("does not answer a non GET request with index.html", async () => {
    const res = await request(app).post("/history/42");

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Route non trouvée");
  });
});

describe("App without a frontend build", () => {
  let app: Express;
  let previousDist: string | undefined;
  let previousTmp: string | undefined;
  let tmpDir: string;

  beforeAll(async () => {
    tmpDir = mkdtempSync(join(tmpdir(), "nexus-tmp-"));
    previousDist = process.env.FRONTEND_DIST;
    previousTmp = process.env.TMP_DIR;
    process.env.FRONTEND_DIST = join(tmpDir, "missing-dist");
    process.env.TMP_DIR = tmpDir;

    vi.resetModules();
    app = (await import("../app.js")).default;
  });

  afterAll(() => {
    if (previousDist === undefined) delete process.env.FRONTEND_DIST;
    else process.env.FRONTEND_DIST = previousDist;

    if (previousTmp === undefined) delete process.env.TMP_DIR;
    else process.env.TMP_DIR = previousTmp;

    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("returns the JSON 404 at the root when there is no build", async () => {
    const res = await request(app).get("/");

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Route non trouvée");
  });
});
