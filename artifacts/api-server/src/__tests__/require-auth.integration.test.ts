import { describe, it, expect, vi, beforeAll } from "vitest";
import request from "supertest";

vi.mock("../services/ytdlp.js", () => ({
  checkYtDlp: vi.fn(() => true),
  getYtDlpDiagnostics: vi.fn(() => ({
    version: "2026.12.06",
    jsRuntime: true,
    remoteComponents: true,
    warnings: [],
  })),
  getYtDlpVersion: vi.fn(() => "2026.12.06"),
  hasJsRuntime: vi.fn(() => true),
  ytDlpEnv: vi.fn(() => process.env),
  getMediaInfo: vi.fn(async (url: string) => ({
    title: "Test",
    url,
    duration: 10,
    formats: [],
  })),
  convertMedia: vi.fn(async () => ({
    filePath: "/tmp/nexus-auth-test.mp4",
    fileName: "nexus-auth-test.mp4",
  })),
  assertSafeMediaUrl: vi.fn(async () => {}),
  cleanToolError: vi.fn(() => "error"),
}));

vi.mock("../services/ffmpeg.js", () => ({
  checkFfmpeg: vi.fn(() => true),
  getFfmpegVersion: vi.fn(() => "ffmpeg version 6.0"),
}));

describe("REQUIRE_AUTH=true", () => {
  let app: import("express").Express;
  let token = "";

  const convert = () =>
    request(app)
      .post("/api/media/convert")
      .set("Authorization", `Bearer ${token}`)
      .send({ url: "https://example.com/video", format: "mp4", quality: "best" });

  beforeAll(async () => {
    process.env.REQUIRE_AUTH = "true";
    app = (await import("../app.js")).default;

    const res = await request(app).post("/api/auth/register").send({
      email: `limit-${Date.now()}@test.local`,
      password: "secret123",
    });
    token = res.body.token;
  });

  it("tells the UI that an account is required", async () => {
    const res = await request(app).get("/api/healthz");
    expect(res.body.authRequired).toBe(true);
  });

  it("refuses a conversion without a token", async () => {
    const res = await request(app)
      .post("/api/media/convert")
      .send({ url: "https://example.com/video", format: "mp4", quality: "best" });

    expect(res.status).toBe(401);
    expect(res.body.code).toBe("MISSING_TOKEN");
  });

  it("allows five conversions then blocks the sixth", async () => {
    for (let i = 1; i <= 5; i += 1) {
      const res = await convert();
      expect(res.status).toBe(201);
    }

    const blocked = await convert();
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe("DAILY_LIMIT_REACHED");
    expect(blocked.body.limit).toBe(5);
    expect(blocked.body.used).toBe(5);
  });

  it("keeps the progress and download links open", async () => {
    const progress = await request(app).get("/api/media/progress/unknown-job");
    expect(progress.status).not.toBe(401);

    const download = await request(app).get("/api/media/download/unknown-job");
    expect(download.status).not.toBe(401);
  });
});
