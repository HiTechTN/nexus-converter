import { describe, it, expect, vi, beforeEach } from "vitest";
import { EventEmitter } from "events";

const { spawnMock, versionState } = vi.hoisted(() => ({
  spawnMock: vi.fn(),
  versionState: { value: "2026.12.06" },
}));

vi.mock("child_process", () => ({
  spawn: spawnMock,
  spawnSync: vi.fn(() => ({
    status: 0,
    stdout: Buffer.from(`${versionState.value}\n`),
    stderr: Buffer.from(""),
  })),
}));

import {
  buildYoutubeWarnings,
  convertMedia,
  versionSupportsRemoteComponents,
} from "../services/ytdlp.js";

interface FakeProcess extends EventEmitter {
  stdout: EventEmitter;
  stderr: EventEmitter;
}

/** Run a fake yt-dlp process: one progress chunk, one output path, then exit. */
function fakeYtDlp(outputPath: string, stderr = ""): FakeProcess {
  const proc = new EventEmitter() as FakeProcess;
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();

  setImmediate(() => {
    if (stderr) proc.stderr.emit("data", Buffer.from(stderr));
    proc.stdout.emit("data", Buffer.from(`${outputPath}\n`));
    proc.emit("close", 0);
  });

  return proc;
}

function spawnArgs(index = 0): string[] {
  return spawnMock.mock.calls[index][1] as string[];
}

/** Value that follows `flag` in the yt-dlp arguments. */
function valueOf(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index === -1 ? undefined : args[index + 1];
}

describe("yt-dlp quality arguments", () => {
  beforeEach(() => {
    spawnMock.mockReset();
  });

  it("limits mp4 video height for 1080p and keeps a fallback", async () => {
    spawnMock.mockImplementation(() => fakeYtDlp("/tmp/nexus-fake/video.mp4"));

    const result = await convertMedia({
      url: "https://example.com/video",
      format: "mp4",
      quality: "1080p",
    });

    const args = spawnArgs();
    const format = valueOf(args, "-f") ?? "";

    expect(format).toContain("[height<=1080]");
    expect(format.endsWith("/best")).toBe(true);
    expect(valueOf(args, "--merge-output-format")).toBe("mp4");
    expect(result.fileName).toBe("video.mp4");
  });

  it("adds no height filter for the best quality", async () => {
    spawnMock.mockImplementation(() => fakeYtDlp("/tmp/nexus-fake/video.mp4"));

    await convertMedia({
      url: "https://example.com/video",
      format: "mp4",
      quality: "best",
    });

    const format = valueOf(spawnArgs(), "-f") ?? "";
    expect(format).not.toContain("height<=");
    expect(format.endsWith("/best")).toBe(true);
  });

  it("maps 4k to a 2160 height limit", async () => {
    spawnMock.mockImplementation(() => fakeYtDlp("/tmp/nexus-fake/video.mkv"));

    await convertMedia({
      url: "https://example.com/video",
      format: "mkv",
      quality: "4k",
    });

    expect(valueOf(spawnArgs(), "-f")).toContain("[height<=2160]");
  });

  it("ignores height for mp3 and extracts the audio", async () => {
    spawnMock.mockImplementation(() => fakeYtDlp("/tmp/nexus-fake/song.mp3"));

    await convertMedia({
      url: "https://example.com/video",
      format: "mp3",
      quality: "720p",
    });

    const args = spawnArgs();

    expect(valueOf(args, "-f")).toBe("bestaudio/best");
    expect(valueOf(args, "--audio-format")).toBe("mp3");
    expect(args).toContain("-x");
    expect(args).not.toContain("--merge-output-format");
  });

  it("allows the remote challenge solver used by YouTube", async () => {
    spawnMock.mockImplementation(() => fakeYtDlp("/tmp/nexus-fake/video.mp4"));

    await convertMedia({
      url: "https://www.youtube.com/watch?v=test",
      format: "mp4",
      quality: "best",
    });

    const args = spawnArgs();
    expect(valueOf(args, "--remote-components")).toBe("ejs:github");
  });

  it("adds the Deno install folder to the yt-dlp PATH", async () => {
    spawnMock.mockImplementation(() => fakeYtDlp("/tmp/nexus-fake/video.mp4"));

    await convertMedia({
      url: "https://www.youtube.com/watch?v=test",
      format: "mp4",
      quality: "best",
    });

    const options = spawnMock.mock.calls[0][2] as { env?: { PATH?: string } };
    expect(options.env?.PATH ?? "").toContain(".deno/bin");
  });

  it("passes the last percentage of a chunk to onProgress", async () => {
    const onProgress = vi.fn();
    spawnMock.mockImplementation(() =>
      fakeYtDlp(
        "/tmp/nexus-fake/video.mp4",
        "\r[download]  10.0% of 1MiB at 1.00MiB/s ETA 00:09\n[download]  50.0% of 1MiB at 1.00MiB/s ETA 00:09\n"
      )
    );

    await convertMedia({
      url: "https://example.com/video",
      format: "mp4",
      quality: "best",
      onProgress,
    });

    expect(onProgress).toHaveBeenCalled();
    const [percent, speed, eta] = onProgress.mock.calls[0];
    expect(percent).toBe(50);
    expect(speed).toBe("1.00MiB/s");
    expect(eta).toBe(9);
  });
});

describe("remote components support", () => {
  beforeEach(() => {
    spawnMock.mockReset();
    versionState.value = "2026.12.06";
  });

  it("accepts recent release dates", () => {
    expect(versionSupportsRemoteComponents("2025.11.12")).toBe(true);
    expect(versionSupportsRemoteComponents("2026.12.06")).toBe(true);
    expect(versionSupportsRemoteComponents("2026.12.06\n")).toBe(true);
  });

  it("rejects old or unreadable versions", () => {
    expect(versionSupportsRemoteComponents("2024.08.06")).toBe(false);
    expect(versionSupportsRemoteComponents("2025.11.11")).toBe(false);
    expect(versionSupportsRemoteComponents("nightly")).toBe(false);
    expect(versionSupportsRemoteComponents("")).toBe(false);
  });

  it("adds --remote-components when yt-dlp is new enough", async () => {
    versionState.value = "2026.12.06";
    spawnMock.mockImplementation(() => fakeYtDlp("/tmp/nexus-fake/video.mp4"));

    await convertMedia({
      url: "https://www.youtube.com/watch?v=test",
      format: "mp4",
      quality: "best",
    });

    expect(valueOf(spawnArgs(), "--remote-components")).toBe("ejs:github");
  });

  it("keeps working with an old yt-dlp that has no --remote-components", async () => {
    versionState.value = "2024.08.06";
    spawnMock.mockImplementation(() => fakeYtDlp("/tmp/nexus-fake/video.mp4"));

    const result = await convertMedia({
      url: "https://www.youtube.com/watch?v=test",
      format: "mp4",
      quality: "best",
    });

    const args = spawnArgs();
    expect(args).not.toContain("--remote-components");
    expect(args).not.toContain("ejs:github");
    expect(valueOf(args, "-f")).toBeTruthy();
    expect(result.fileName).toBe("video.mp4");
  });

  it("drops the option when the version cannot be read", async () => {
    versionState.value = "unknown";
    spawnMock.mockImplementation(() => fakeYtDlp("/tmp/nexus-fake/video.mp4"));

    await convertMedia({
      url: "https://www.youtube.com/watch?v=test",
      format: "mp4",
      quality: "best",
    });

    expect(spawnArgs()).not.toContain("--remote-components");
  });
});

describe("YouTube health warnings", () => {
  it("is silent when yt-dlp is recent and Deno is present", () => {
    expect(buildYoutubeWarnings("2026.12.06", true)).toEqual([]);
  });

  it("explains an old yt-dlp and gives the update command", () => {
    const warnings = buildYoutubeWarnings("2024.01.01", true);

    expect(warnings).toHaveLength(1);
    expect(warnings[0].code).toBe("yt-dlp-old");
    expect(warnings[0].command).toContain("pip install");
  });

  it("explains a missing Deno and gives the install command", () => {
    const warnings = buildYoutubeWarnings("2026.12.06", false);

    expect(warnings).toHaveLength(1);
    expect(warnings[0].code).toBe("deno-missing");
    expect(warnings[0].command).toContain("deno.land/install.sh");
  });

  it("reports missing yt-dlp instead of a version problem", () => {
    const warnings = buildYoutubeWarnings(null, false);

    expect(warnings.map((warning) => warning.code)).toEqual([
      "yt-dlp-missing",
      "deno-missing",
    ]);
  });
});
