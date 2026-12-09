import { spawn, spawnSync } from "child_process";
import { existsSync, readdirSync } from "fs";
import { mkdtemp } from "fs/promises";
import { delimiter, join } from "path";
import { homedir, tmpdir } from "os";

/**
 * Find yt-dlp binary path
 */
function findYtDlp(): string {
  const envPath = process.env.YTDLP_PATH;
  if (envPath && existsSync(envPath)) return envPath;

  // Common locations
  const candidates = ["yt-dlp", "/usr/local/bin/yt-dlp", "/usr/bin/yt-dlp"];
  for (const candidate of candidates) {
    try {
      const result = spawnSync(candidate, ["--version"], { stdio: "pipe" });
      if (result.status === 0) return candidate;
    } catch {
      continue;
    }
  }
  return "yt-dlp"; // fallback
}

const YTDLP_BIN = findYtDlp();

/**
 * YouTube asks for a JavaScript challenge before it gives some formats.
 * yt-dlp solves it with Deno, and finds Deno only through PATH. Add the usual
 * user install folder so the server works even when the shell is not set up.
 */
export function ytDlpEnv(): NodeJS.ProcessEnv {
  const denoBin = join(homedir(), ".deno", "bin");
  return {
    ...process.env,
    PATH: [denoBin, process.env.PATH].filter(Boolean).join(delimiter),
  };
}

/**
 * `--remote-components` arrived in yt-dlp 2025.11.12. Older builds stop with
 * "no such option", so pass it only when the installed version knows it.
 */
const REMOTE_COMPONENTS_MIN_RELEASE = "2025.11.12";

/** True when a yt-dlp version string is new enough for --remote-components. */
export function versionSupportsRemoteComponents(version: string): boolean {
  const match = /^(\d{4})\.(\d{2})\.(\d{2})/.exec(version.trim());
  if (!match) return false;
  // Release dates are zero padded, so a string compare is a date compare.
  return `${match[1]}.${match[2]}.${match[3]}` >= REMOTE_COMPONENTS_MIN_RELEASE;
}

/** Installed yt-dlp version, or null when the binary does not answer. */
export function getYtDlpVersion(): string | null {
  try {
    const result = spawnSync(YTDLP_BIN, ["--version"], {
      stdio: "pipe",
      timeout: 10_000,
      env: ytDlpEnv(),
    });
    if (result.status !== 0) return null;
    const version = result.stdout?.toString().trim() ?? "";
    return version || null;
  } catch {
    return null;
  }
}

/** True when yt-dlp can find Deno to solve the YouTube challenge. */
export function hasJsRuntime(): boolean {
  try {
    const result = spawnSync("deno", ["--version"], {
      stdio: "pipe",
      timeout: 10_000,
      env: ytDlpEnv(),
    });
    return result.status === 0;
  } catch {
    return false;
  }
}

/** A problem the user can fix, shown in the UI and at startup. */
export interface YtDlpWarning {
  code: "yt-dlp-missing" | "deno-missing" | "yt-dlp-old";
  message: string;
  command?: string;
}

/** Plain function, so the health route and tests share the same wording. */
export function buildYoutubeWarnings(
  version: string | null,
  jsRuntime: boolean
): YtDlpWarning[] {
  const warnings: YtDlpWarning[] = [];

  if (!version) {
    warnings.push({
      code: "yt-dlp-missing",
      message: "yt-dlp n'est pas installé : aucune conversion ne peut démarrer.",
      command: "python3 -m pip install --user -U yt-dlp",
    });
  } else if (!versionSupportsRemoteComponents(version)) {
    warnings.push({
      code: "yt-dlp-old",
      message: `yt-dlp ${version} est ancien : YouTube propose moins de formats.`,
      command: "python3 -m pip install --user -U yt-dlp",
    });
  }

  if (!jsRuntime) {
    warnings.push({
      code: "deno-missing",
      message:
        "Deno manque : YouTube donne moins de formats (qualité plus basse).",
      command: "curl -fsSL https://deno.land/install.sh | sh -s -- -y",
    });
  }

  return warnings;
}

/** What the server knows about yt-dlp, for startup and health messages. */
export interface YtDlpDiagnostics {
  version: string | null;
  jsRuntime: boolean;
  remoteComponents: boolean;
  warnings: YtDlpWarning[];
}

export function getYtDlpDiagnostics(): YtDlpDiagnostics {
  const version = getYtDlpVersion();
  const jsRuntime = hasJsRuntime();
  return {
    version,
    jsRuntime,
    remoteComponents:
      version !== null && versionSupportsRemoteComponents(version),
    warnings: buildYoutubeWarnings(version, jsRuntime),
  };
}

/** Ask yt-dlp its version. A failed check means: do not use the option. */
function supportsRemoteComponents(): boolean {
  const version = getYtDlpVersion();
  return version !== null && versionSupportsRemoteComponents(version);
}

/** yt-dlp fetches its challenge solver from GitHub only when needed. */
function jsRuntimeArgs(): string[] {
  return supportsRemoteComponents()
    ? ["--remote-components", "ejs:github"]
    : [];
}

export interface MediaInfo {
  title: string;
  url: string;
  duration: number;
  thumbnail?: string;
  formats: Array<{
    format_id: string;
    ext: string;
    resolution?: string;
    filesize?: number;
    format_note?: string;
    vcodec?: string;
    acodec?: string;
    fps?: number;
  }>;
  webpage_url?: string;
}

/**
 * Keep only useful lines of a yt-dlp/FFmpeg error message.
 * Warnings are noise for the user, ERROR lines are the real cause.
 */
export function cleanToolError(stderr: string, code: number | null): string {
  const lines = stderr
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const errors = lines.filter((line) => line.startsWith("ERROR"));
  if (errors.length > 0) return errors[errors.length - 1];

  const withoutWarnings = lines.filter((line) => !line.startsWith("WARNING"));
  if (withoutWarnings.length > 0) return withoutWarnings[withoutWarnings.length - 1];

  return `yt-dlp exited with code ${code}`;
}

/**
 * Get media info from a URL
 */
export async function getMediaInfo(url: string): Promise<MediaInfo> {
  return new Promise((resolve, reject) => {
    const args = [
      "--dump-json",
      "--no-playlist",
      "--no-warnings",
      ...jsRuntimeArgs(),
      "--flat",
      url,
    ];

    const proc = spawn(YTDLP_BIN, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: ytDlpEnv(),
    });

    let stdout = "";
    let stderr = "";

    proc.stdout.on("data", (data: Buffer) => {
      stdout += data.toString();
    });

    proc.stderr.on("data", (data: Buffer) => {
      stderr += data.toString();
    });

    proc.on("close", (code) => {
      if (code !== 0) {
        return reject(new Error(cleanToolError(stderr, code)));
      }
      try {
        const parsed = JSON.parse(stdout.split("\n")[0]);
        resolve({
          title: parsed.title || parsed.fulltitle || "Untitled",
          url: parsed.webpage_url || url,
          duration: parsed.duration || 0,
          thumbnail: parsed.thumbnail,
          formats: (parsed.formats || []).map((f: Record<string, unknown>) => ({
            format_id: String(f.format_id || ""),
            ext: String(f.ext || ""),
            resolution: f.resolution ? String(f.resolution) : undefined,
            filesize: f.filesize ? Number(f.filesize) : undefined,
            format_note: f.format_note ? String(f.format_note) : undefined,
            vcodec: f.vcodec ? String(f.vcodec) : undefined,
            acodec: f.acodec ? String(f.acodec) : undefined,
            fps: f.fps ? Number(f.fps) : undefined,
          })),
          webpage_url: parsed.webpage_url,
        });
      } catch (e) {
        reject(new Error("Failed to parse yt-dlp output"));
      }
    });

    proc.on("error", (err) => {
      reject(new Error(`yt-dlp not found: ${err.message}`));
    });
  });
}

export interface ConvertOptions {
  url: string;
  format: string;
  quality: string;
  onProgress?: (percent: number, speed?: string, eta?: number) => void;
}

/**
 * Download and convert media using yt-dlp + FFmpeg
 * Returns the path to the output file
 */
export async function convertMedia(
  options: ConvertOptions
): Promise<{ filePath: string; fileName: string }> {
  const tmpDir = await mkdtemp(join(tmpdir(), "nexus-converter-"));
  const outputTemplate = join(tmpDir, "%(title)s.%(ext)s");

  // Map UI quality labels to a max video height
  const heightMap: Record<string, number | undefined> = {
    "480p": 480,
    "720p": 720,
    "1080p": 1080,
    "4k": 2160,
    best: undefined,
  };
  const maxHeight = heightMap[options.quality];
  const heightFilter = maxHeight ? `[height<=${maxHeight}]` : "";

  // The final /best fallback keeps direct URLs and sites without height
  // metadata working when a quality filter cannot match any format.
  const videoFormat =
    options.format === "mp4"
      ? `bestvideo${heightFilter}[ext=mp4]+bestaudio[ext=m4a]/best${heightFilter}[ext=mp4]/bestvideo${heightFilter}+bestaudio/best${heightFilter}/best`
      : `bestvideo${heightFilter}+bestaudio/best${heightFilter}/best`;

  const formatMap: Record<string, string> = {
    mp4: videoFormat,
    mkv: videoFormat,
    mp3: "bestaudio/best",
    wav: "bestaudio/best",
  };

  const formatOpt = formatMap[options.format] || formatMap.mp4;

  const args = [
    "--no-playlist",
    "--newline",
    "--no-warnings",
    ...jsRuntimeArgs(),
    "--print", "after_move:filepath",
    "-o", outputTemplate,
    "-f", formatOpt,
    ...(options.format === "mp3" || options.format === "wav"
      ? ["-x", "--audio-format", options.format]
      : ["--merge-output-format", options.format]),
    options.url,
  ];

  return new Promise((resolve, reject) => {
    const proc = spawn(YTDLP_BIN, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: ytDlpEnv(),
    });

    let stderr = "";
    let outputFile = "";

    proc.stdout.on("data", (data: Buffer) => {
      const line = data.toString().trim();
      if (line && !line.startsWith("[")) {
        outputFile = line;
      }
    });

    proc.stderr.on("data", (data: Buffer) => {
      stderr += data.toString();
      // Parse progress from yt-dlp stderr output.
      // One chunk can hold several lines: keep the last percent value.
      const text = data.toString();
      const matches = [...text.matchAll(/(\d+(?:\.\d+)?)%/g)];
      if (matches.length > 0 && options.onProgress) {
        const percent = parseFloat(matches[matches.length - 1][1]);
        const speedMatch = text.match(/at\s+([\d.]+[KMG]?i?B\/s)/);
        const etaMatch = text.match(/ETA\s+(\d+):(\d+)/);
        const speed = speedMatch ? speedMatch[1] : undefined;
        const eta = etaMatch
          ? parseInt(etaMatch[1]) * 60 + parseInt(etaMatch[2])
          : undefined;
        options.onProgress(Math.min(percent, 100), speed, eta);
      }
    });

    proc.on("close", (code) => {
      if (code !== 0) {
        return reject(new Error(cleanToolError(stderr, code)));
      }
      if (!outputFile) {
        return reject(new Error("Could not determine output file path"));
      }

      // Verify the output file exists; if not, find it in the temp directory
      let finalPath = outputFile;
      if (!existsSync(finalPath)) {
        const files = readdirSync(tmpDir);
        const targetExt = "." + options.format;
        const match = files.find((f) => f.endsWith(targetExt));
        if (match) {
          finalPath = join(tmpDir, match);
        } else if (files.length > 0) {
          finalPath = join(tmpDir, files[0]);
        }
      }

      const fileName = finalPath.split("/").pop() || "output." + options.format;
      resolve({ filePath: finalPath, fileName });
    });

    proc.on("error", (err) => {
      reject(new Error(`yt-dlp not found: ${err.message}`));
    });
  });
}

/**
 * Check if yt-dlp is available
 */
export function checkYtDlp(): boolean {
  try {
    const result = spawnSync(YTDLP_BIN, ["--version"], { stdio: "pipe" });
    return result.status === 0;
  } catch {
    return false;
  }
}
