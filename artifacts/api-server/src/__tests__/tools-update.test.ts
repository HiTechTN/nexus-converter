import { describe, it, expect, vi, beforeEach } from "vitest";
import { EventEmitter } from "events";

const { spawnMock, state } = vi.hoisted(() => ({
  spawnMock: vi.fn(),
  state: { version: "2026.12.06", deno: true, exitCode: 0 },
}));

vi.mock("child_process", () => ({
  spawn: spawnMock,
  spawnSync: vi.fn(() => ({ status: 0, stdout: Buffer.from(""), stderr: Buffer.from("") })),
}));

vi.mock("../services/ytdlp.js", () => ({
  ytDlpEnv: () => process.env,
  getYtDlpVersion: vi.fn(() => state.version),
  hasJsRuntime: vi.fn(() => state.deno),
}));

import { updateTools } from "../services/tools-update.js";

function fakeProcess() {
  const proc = new EventEmitter() as EventEmitter & {
    stdout: EventEmitter;
    stderr: EventEmitter;
    kill: () => void;
  };
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  proc.kill = vi.fn();
  setImmediate(() => {
    proc.stdout.emit("data", Buffer.from("ok"));
    proc.emit("close", state.exitCode);
  });
  return proc;
}

function commandArgs(index = 0): string[] {
  const call = spawnMock.mock.calls[index];
  return [call[0] as string, ...(call[1] as string[])];
}

describe("updateTools", () => {
  beforeEach(() => {
    spawnMock.mockReset();
    spawnMock.mockImplementation(() => fakeProcess());
    state.version = "2026.12.06";
    state.deno = true;
    state.exitCode = 0;
  });

  it("updates yt-dlp with pip and Deno after it", async () => {
    const results = await updateTools();

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({ tool: "yt-dlp", ok: true });
    expect(results[0].message).toContain("2026.12.06");
    expect(commandArgs(0)).toEqual([
      "python3",
      "-m",
      "pip",
      "install",
      "--user",
      "--break-system-packages",
      "-U",
      "yt-dlp",
    ]);
    expect(commandArgs(1)).toEqual(["deno", "upgrade"]);
    expect(results[1]).toMatchObject({ tool: "deno", ok: true });
  });

  it("does not run deno upgrade when Deno is missing", async () => {
    state.deno = false;

    const results = await updateTools();

    expect(spawnMock).toHaveBeenCalledTimes(1);
    expect(results[1]).toMatchObject({ tool: "deno", ok: false });
    expect(results[1].message).toContain("deno.land/install.sh");
  });

  it("reports a failed yt-dlp update with the end of the output", async () => {
    state.exitCode = 1;

    const results = await updateTools();

    expect(results[0]).toMatchObject({ tool: "yt-dlp", ok: false });
    expect(results[0].output).toContain("ok");
  });
});
