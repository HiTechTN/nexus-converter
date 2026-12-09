import { spawn, spawnSync } from "child_process";
import { existsSync, readdirSync } from "fs";
import { mkdtemp } from "fs/promises";
import { delimiter, join } from "path";
import { homedir, tmpdir } from "os";
import { lookup } from "dns/promises";
import { isIP } from "net";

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

/**
 * Detect media on any website, not only YouTube.
 *
 * yt-dlp knows about 1000+ sites, and its generic extractor handles
 * direct file links (mp4, mp3, wav, webm, m3u8...) and ordinary web
 * pages that embed a video or an audio file. getMediaInfo does one
 * full scan. A dump can be a list (a page with several videos); the
 * first playable item is the media.
 *
 * Security: only http(s) URLs reach yt-dlp, and private addresses are
 * refused, so the server cannot be made to fetch its own network.
 */
export function isPrivateOrLocalHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (host.includes(":")) return true; // IPv6 literal: refuse all, simple and safe
  const parts = host.split(".");
  if (parts.length === 4 && parts.every((p) => /^\d+$/.test(p))) {
    const [a, b] = parts.map(Number);
    return (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  return false;
}

/** True when the URL is a public http(s) address yt-dlp may fetch. */
export function isSafeMediaUrl(value: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  if (!parsed.hostname) return false;
  return !isPrivateOrLocalHost(parsed.hostname);
}

/**
 * True when a resolved address is private or local.
 *
 * The name check above is not enough: a public name can point to a
 * private address. assertSafeMediaUrl resolves the name and
 * refuses when any address is private or local, and also when the
 * lookup fails (the link cannot be fetched without an address).
 *
 * IPv6 literals are refused outright above. For resolved IPv6 we
 * refuse loopback, link-local, and unique-local ranges. A mapped
 * IPv4 address is judged by its IPv4 part.
 */
export function isPrivateOrLocalAddress(address: string): boolean {
  const addr = address.trim().toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(addr);
  if (mapped) return isPrivateOrLocalHost(mapped[1]);
  if (addr.includes(":")) {
    if (addr === "::1" || addr === "::") return true;
    if (/^fe[89ab]/.test(addr)) return true; // fe80::/10 link-local
    if (/^f[cd]/.test(addr)) return true; // fc00::/7 unique local
    return false;
  }
  return isPrivateOrLocalHost(addr);
}

const REFUSED_URL = "URL refusée : seuls les liens http/https publics sont acceptés.";

export interface PinnedUrl {
  url: string;
  host: string;
  address: string;
}

export function pinUrlToAddress(value: string, address: string): PinnedUrl {
  const parsed = new URL(value);
  return { url: value, host: parsed.hostname, address };
}

export async function assertSafeMediaUrl(value: string): Promise<PinnedUrl> {
  if (!isSafeMediaUrl(value)) throw new Error(REFUSED_URL);
  const parsed = new URL(value);
  const hostname = parsed.hostname;
  if (isIP(hostname)) return { url: value, host: hostname, address: hostname };
  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await lookup(hostname, { all: true });
  } catch {
    throw new Error(REFUSED_URL);
  }
  if (addresses.some((a) => isPrivateOrLocalAddress(a.address))) {
    throw new Error(REFUSED_URL);
  }
  const chosen = addresses.find((a) => a.family === 4) ?? addresses[0];
  return pinUrlToAddress(value, chosen.address);
}

const PINNED_SCRIPT = join(
  new URL("..", import.meta.url).pathname,
  "scripts",
  "ytdlp_pinned.py"
);

/**
 * Run yt-dlp through the pinned-address helper.
 *
 * The helper replaces getaddrinfo for the checked host only, so
 * yt-dlp fetches the address the guard already refused or accepted.
 * The URL keeps the real host name: SNI, Host and the certificate
 * check stay normal. yt-dlp has no CLI flag for this (an address in
 * the URL breaks the certificate check), so the helper runs the
 * yt-dlp Python library, the same engine the CLI uses.
 */
function runPinnedYtDlp(
  request: Record<string, unknown>,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const proc = spawn("python3", [PINNED_SCRIPT], {
      stdio: ["pipe", "pipe", "pipe"],
      env: ytDlpEnv(),
      detached: signal !== undefined,
    });
    // Stop the whole helper tree (helper plus its ffmpeg children).
    const onAbort = () => {
      try {
        if (proc.pid) process.kill(-proc.pid, "SIGKILL");
      } catch {
        proc.kill("SIGKILL");
      }
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    let stdout = "";
    let stderr = "";
    let lastLine = "";

    proc.stdout.on("data", (data: Buffer) => {
      stdout += data.toString();
      // yt-dlp prints [download] text on the same stream. Find the
      // JSON objects in it; ignore the rest.
      let start = stdout.indexOf("{");
      while (start !== -1) {
        const end = stdout.indexOf("}", start);
        if (end === -1) break;
        const candidate = stdout.slice(start, end + 1);
        try {
          const parsed = JSON.parse(candidate) as Record<string, unknown>;
          lastLine = candidate;
          if (typeof parsed.progress === "number" && onProgress) {
            onProgress(Math.min(parsed.progress, 100));
          }
          stdout = stdout.slice(end + 1);
        } catch {
          // not JSON yet; keep it for more data
          break;
        }
        start = stdout.indexOf("{");
      }
      // Drop plain download text so the buffer stays small.
      if (!stdout.includes("{")) {
        stdout = "";
      } else if (stdout.length > 8192 && !stdout.trimStart().startsWith("{")) {
        const cut = stdout.indexOf("{");
        stdout = cut === -1 ? "" : stdout.slice(cut);
      }
    });
    proc.stderr.on("data", (data: Buffer) => {
      stderr += data.toString();
    });
    proc.on("error", (err) => {
      signal?.removeEventListener("abort", onAbort);
      reject(err);
    });
    proc.on("close", (code) => {
      signal?.removeEventListener("abort", onAbort);
      const line = lastLine || stdout.trim().slice(stdout.trim().indexOf("{"));
      if (!line) {
        return reject(
          new Error(cleanToolError(stderr, code) || "yt-dlp helper gave no result")
        );
      }
      try {
        const parsed = JSON.parse(line) as Record<string, unknown>;
        if (typeof parsed.error === "string") {
          return reject(new Error(parsed.error));
        }
        resolve(parsed);
      } catch {
        reject(new Error("yt-dlp helper gave an unreadable result"));
      }
    });
    proc.stdin.write(JSON.stringify(request));
    proc.stdin.end();
  });
}

function pinnedRequest(pinned: PinnedUrl): Record<string, unknown> {
  return {
    url: pinned.url,
    pinnedHost: pinned.host,
    pinnedAddress: pinned.address,
    remoteComponents: supportsRemoteComponents(),
  };
}

/** Direct media file extensions, used by the fallback below. */
const DIRECT_MEDIA_EXT = /\.(mp4|m4v|mov|webm|mkv|avi|mp3|m4a|opus|ogg|flac|wav|m3u8|mpd)([?#]|$)/i;

export function isDirectMediaUrl(value: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  return DIRECT_MEDIA_EXT.test(parsed.pathname);
}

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
 * Ask the pinned helper for a media dump.
 *
 * yt-dlp exits with an empty dump for some pages, and with a real
 * error for others. A real error rejects, so the caller can show
 * the cause. No dump at all resolves to null.
 */
async function runDumpJson(pinned: PinnedUrl): Promise<unknown> {
  const result = await runPinnedYtDlp({
    mode: "info",
    ...pinnedRequest(pinned),
  });
  return result.info ?? null;
}

/**
 * Turn a raw yt-dlp dump into MediaInfo.
 *
 * A dump can be a single video, or a list (playlist / page with many
 * videos). In the list case, take the first entry that carries a
 * usable address: its own `url`, a `webpage_url`, then the echoed
 * input URL. An entry without any address is skipped.
 *
 * Returns null when the dump has no video data at all.
 */
export function toMediaInfo(
  parsed: unknown,
  inputUrl: string
): MediaInfo | null {
  if (!parsed || typeof parsed !== "object") return null;
  const root = parsed as Record<string, unknown>;

  let item: Record<string, unknown> = root;
  const entries = Array.isArray(root.entries) ? root.entries : [];
  if (entries.length > 0) {
    const first = entries.find(
      (e) =>
        e &&
        typeof e === "object" &&
        (typeof (e as Record<string, unknown>).url === "string" ||
          typeof (e as Record<string, unknown>).webpage_url === "string")
    ) as Record<string, unknown> | undefined;
    if (!first) return null;
    item = first;
  }

  const itemUrl =
    (typeof item.url === "string" && item.url) ||
    (typeof item.webpage_url === "string" && item.webpage_url) ||
    "";
  const formatsRaw = Array.isArray(item.formats) ? item.formats : [];
  const hasMedia =
    itemUrl !== "" ||
    formatsRaw.length > 0 ||
    typeof item.title === "string" ||
    typeof item.ext === "string";
  if (!hasMedia) return null;

  const title =
    (typeof item.title === "string" && item.title) ||
    (typeof item.fulltitle === "string" && item.fulltitle) ||
    (typeof root.title === "string" && root.title) ||
    "Sans titre";

  return {
    title,
    url: itemUrl || inputUrl,
    duration: typeof item.duration === "number" ? item.duration : 0,
    thumbnail:
      typeof item.thumbnail === "string" ? item.thumbnail : undefined,
    formats: formatsRaw.map((f: unknown) => {
      const rec = (f ?? {}) as Record<string, unknown>;
      return {
        format_id: String(rec.format_id ?? ""),
        ext: String(rec.ext ?? ""),
        resolution: rec.resolution ? String(rec.resolution) : undefined,
        filesize: rec.filesize ? Number(rec.filesize) : undefined,
        format_note: rec.format_note ? String(rec.format_note) : undefined,
        vcodec: rec.vcodec ? String(rec.vcodec) : undefined,
        acodec: rec.acodec ? String(rec.acodec) : undefined,
        fps: rec.fps ? Number(rec.fps) : undefined,
      };
    }),
    webpage_url:
      typeof item.webpage_url === "string" ? item.webpage_url : undefined,
  };
}

/**
 * Get media info from any URL. yt-dlp's generic extractor already
 * handles direct files, streams, and pages that embed media, so no
 * site list is needed. One full scan. The flat scan is not needed:
 * it returned the same entries, only slower up-front work and a
 * second process when it found nothing.
 *
 * A dump can be one video or a list. toMediaInfo takes the first
 * playable item. When the scan fails or finds nothing, a direct
 * media link is still accepted as one format, so the user can
 * convert it. Otherwise the tool error is shown to the user.
 */
export async function getMediaInfo(url: string): Promise<MediaInfo> {
  const pinned = await assertSafeMediaUrl(url);

  let lastError: Error | null = null;
  let dumped: unknown = null;
  try {
    dumped = await runDumpJson(pinned);
  } catch (err) {
    lastError = err instanceof Error ? err : new Error(String(err));
  }
  const info = toMediaInfo(dumped, url);
  if (info) return info;

  if (isDirectMediaUrl(url)) {
    const match = /\.([a-z0-9]+)$/i.exec(new URL(url).pathname);
    const ext = match ? match[1].toLowerCase() : "mp4";
    return {
      title: "Fichier média direct",
      url,
      duration: 0,
      formats: [{ format_id: "direct", ext }],
      webpage_url: url,
    };
  }

  if (lastError) throw lastError;
  throw new Error(
    "Aucun média détecté sur cette page. Collez le lien direct vers le fichier (.mp4, .mp3, .m3u8…) ou une page qui contient une vidéo."
  );
}

export interface ConvertOptions {
  url: string;
  format: string;
  quality: string;
  onProgress?: (percent: number, speed?: string, eta?: number) => void;
  signal?: AbortSignal;
}

/**
 * Download and convert media using yt-dlp + FFmpeg
 * Returns the path to the output file
 */
export async function convertMedia(
  options: ConvertOptions
): Promise<{ filePath: string; fileName: string }> {
  const pinned = await assertSafeMediaUrl(options.url);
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

  const result = await runPinnedYtDlp(
    {
      mode: "convert",
      url: pinned.url,
      pinnedHost: pinned.host,
      pinnedAddress: pinned.address,
      remoteComponents: supportsRemoteComponents(),
      format: formatOpt,
      outtmpl: outputTemplate,
      mergeFormat:
        options.format === "mp3" || options.format === "wav"
          ? undefined
          : options.format,
      audioFormat:
        options.format === "mp3" || options.format === "wav"
          ? options.format
          : undefined,
    },
    options.onProgress ? (percent) => options.onProgress?.(percent) : undefined,
    options.signal
  );

  const printedPath =
    typeof result.filePath === "string" ? result.filePath : "";

  // yt-dlp prints no path for a list dump. Trust a printed path as
  // the result. When there is none, take the file left in the temp
  // folder instead of failing.
  let finalPath = printedPath;
  if (!finalPath) {
    const dirFiles = readdirSync(tmpDir).filter(
      (f) => !f.endsWith(".part") && !f.endsWith(".ytdl")
    );
    const targetExt = "." + options.format;
    const match = dirFiles.find((f) => f.endsWith(targetExt)) ?? dirFiles[0];
    if (!match) {
      throw new Error(
        "Aucun fichier produit : la page ne contient peut-être pas de média téléchargeable."
      );
    }
    finalPath = join(tmpDir, match);
  }

  const fileName = finalPath.split("/").pop() || "output." + options.format;
  return { filePath: finalPath, fileName };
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
