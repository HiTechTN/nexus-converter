import { spawn } from "child_process";
import { getYtDlpVersion, hasJsRuntime, ytDlpEnv } from "./ytdlp.js";

/** Result of one tool update, shown in the UI. */
export interface ToolUpdateResult {
  tool: "yt-dlp" | "deno";
  ok: boolean;
  message: string;
  output?: string;
}

interface RunResult {
  ok: boolean;
  output: string;
  missing: boolean;
}

const DENO_INSTALL_COMMAND = "curl -fsSL https://deno.land/install.sh | sh -s -- -y";

/** Run a command without a shell and keep the end of its output. */
function run(
  command: string,
  args: string[],
  timeoutMs = 180_000
): Promise<RunResult> {
  return new Promise((resolve) => {
    let output = "";
    let settled = false;

    const finish = (result: RunResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const proc = spawn(command, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: ytDlpEnv(),
    });

    const timer = setTimeout(() => {
      proc.kill();
      finish({
        ok: false,
        output: `${output}\nDélai dépassé (${timeoutMs / 1000} s)`,
        missing: false,
      });
    }, timeoutMs);

    proc.stdout?.on("data", (data: Buffer) => {
      output += data.toString();
    });
    proc.stderr?.on("data", (data: Buffer) => {
      output += data.toString();
    });
    proc.on("error", (err: NodeJS.ErrnoException) => {
      finish({
        ok: false,
        output: err.message,
        missing: err.code === "ENOENT",
      });
    });
    proc.on("close", (code) => {
      finish({ ok: code === 0, output: output.trim(), missing: false });
    });
  });
}

/** Last lines only: enough to explain a failure in the UI. */
function tail(text: string, max = 600): string {
  return text.length > max ? text.slice(-max) : text;
}

let updating = false;

/** The route says 409 while this is true. */
export function isToolsUpdateRunning(): boolean {
  return updating;
}

/**
 * Update the tools that decide YouTube quality: yt-dlp and Deno.
 * FFmpeg comes from the operating system, so it is left alone.
 */
export async function updateTools(): Promise<ToolUpdateResult[]> {
  updating = true;
  try {
    const results: ToolUpdateResult[] = [];

    // ─── yt-dlp ──────────────────────────────────────────────────────────────
    const before = getYtDlpVersion();
    let pip = await run("python3", [
      "-m",
      "pip",
      "install",
      "--user",
      "--break-system-packages",
      "-U",
      "yt-dlp",
    ]);

    // pip without PEP 668 support (older pip) rejects --break-system-packages.
    if (!pip.ok && !pip.missing) {
      pip = await run("python3", [
        "-m",
        "pip",
        "install",
        "--user",
        "-U",
        "yt-dlp",
      ]);
    }

    // Standalone yt-dlp builds update themselves.
    if (!pip.ok && !before?.includes(".")) {
      pip = await run("yt-dlp", ["-U"]);
    }

    const after = getYtDlpVersion();
    results.push({
      tool: "yt-dlp",
      ok: pip.ok && after !== null,
      message: after
        ? `yt-dlp ${after}${before && before !== after ? ` (avant : ${before})` : ""}`
        : "Impossible de lire la version de yt-dlp après la mise à jour.",
      output: pip.ok ? undefined : tail(pip.output),
    });

    // ─── Deno ────────────────────────────────────────────────────────────────
    if (!hasJsRuntime()) {
      results.push({
        tool: "deno",
        ok: false,
        message: `Deno n'est pas installé. Commande : ${DENO_INSTALL_COMMAND}`,
      });
    } else {
      const deno = await run("deno", ["upgrade"], 120_000);
      results.push({
        tool: "deno",
        ok: deno.ok,
        message: deno.ok
          ? "Deno est à jour."
          : "La mise à jour de Deno a échoué.",
        output: deno.ok ? undefined : tail(deno.output),
      });
    }

    return results;
  } finally {
    updating = false;
  }
}
