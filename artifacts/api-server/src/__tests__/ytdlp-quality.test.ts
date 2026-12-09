import { describe, it, expect, vi, beforeEach } from "vitest";
import { EventEmitter } from "events";

const { spawnMock, versionState, lookupMock } = vi.hoisted(() => ({
  spawnMock: vi.fn(),
  versionState: { value: "2026.12.06" },
  lookupMock: vi.fn(),
}));

vi.mock("dns/promises", () => ({ lookup: lookupMock }));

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
  stdin: EventEmitter & { write: (data: string) => void; end: () => void };
  stdout: EventEmitter;
  stderr: EventEmitter;
}

/** Run a fake pinned helper: progress, one result line, then exit. */
function fakeYtDlp(outputPath: string, stderr = ""): FakeProcess {
  const proc = new EventEmitter() as FakeProcess;
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  proc.stdin = Object.assign(new EventEmitter(), {
    data: "",
    write(this: { data: string }, chunk: string) {
      this.data += chunk;
    },
    end: () => {},
  }) as FakeProcess["stdin"] & { data: string };

  setImmediate(() => {
    if (stderr) proc.stderr.emit("data", Buffer.from(stderr));
    proc.stdout.emit("data", Buffer.from('{"progress":50}\n'));
    proc.stdout.emit(
      "data",
      Buffer.from(`${JSON.stringify({ filePath: outputPath })}\n`)
    );
    proc.emit("close", 0);
  });

  return proc;
}

function helperRequestRaw(index = 0): Record<string, unknown> {
  const proc = spawnMock.mock.results[index]?.value as
    | (FakeProcess & { stdin: { data: string } })
    | undefined;
  return JSON.parse(proc?.stdin.data ?? "{}") as Record<string, unknown>;
}

function spawnArgs(index = 0): string[] {
  return spawnMock.mock.calls[index][1] as string[];
}

beforeEach(() => {
  lookupMock.mockReset();
  lookupMock.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
});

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

    const request = helperRequestRaw();
    const format = String(request.format ?? "");

    expect(format).toContain("[height<=1080]");
    expect(format.endsWith("/best")).toBe(true);
    expect(request.mergeFormat).toBe("mp4");
    expect(result.fileName).toBe("video.mp4");
  });

  it("adds no height filter for the best quality", async () => {
    spawnMock.mockImplementation(() => fakeYtDlp("/tmp/nexus-fake/video.mp4"));

    await convertMedia({
      url: "https://example.com/video",
      format: "mp4",
      quality: "best",
    });

    const request = helperRequestRaw();
    const format = String(request.format ?? "");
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

    const request = helperRequestRaw();
    expect(String(request.format ?? "")).toContain("[height<=2160]");
  });

  it("ignores height for mp3 and extracts the audio", async () => {
    spawnMock.mockImplementation(() => fakeYtDlp("/tmp/nexus-fake/song.mp3"));

    await convertMedia({
      url: "https://example.com/video",
      format: "mp3",
      quality: "720p",
    });

    const request = helperRequestRaw();

    expect(request.format).toBe("bestaudio/best");
    expect(request.audioFormat).toBe("mp3");
    expect(request.mergeFormat).toBeUndefined();
  });

  it("allows the remote challenge solver used by YouTube", async () => {
    spawnMock.mockImplementation(() => fakeYtDlp("/tmp/nexus-fake/video.mp4"));

    await convertMedia({
      url: "https://www.youtube.com/watch?v=test",
      format: "mp4",
      quality: "best",
    });

    expect(helperRequestRaw().remoteComponents).toBe(true);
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

  it("fetches the checked address, not the name again", async () => {
    spawnMock.mockImplementation(() => fakeYtDlp("/tmp/nexus-fake/video.mp4"));

    await convertMedia({
      url: "https://example.com/video",
      format: "mp4",
      quality: "best",
    });

    const request = helperRequestRaw();
    expect(request.url).toBe("https://example.com/video");
    expect(request.pinnedHost).toBe("example.com");
    expect(request.pinnedAddress).toBe("93.184.216.34");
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

    expect(onProgress).toHaveBeenCalledWith(50);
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

    expect(helperRequestRaw().remoteComponents).toBe(true);
  });

  it("keeps working with an old yt-dlp that has no remote solver", async () => {
    versionState.value = "2024.08.06";
    spawnMock.mockImplementation(() => fakeYtDlp("/tmp/nexus-fake/video.mp4"));

    const result = await convertMedia({
      url: "https://www.youtube.com/watch?v=test",
      format: "mp4",
      quality: "best",
    });

    const request = helperRequestRaw();
    expect(request.remoteComponents).toBe(false);
    expect(String(request.format ?? "")).toBeTruthy();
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

    expect(helperRequestRaw().remoteComponents).toBe(false);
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
