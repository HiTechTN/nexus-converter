import { readPort } from "./env.js";
import app from "./app.js";
import { checkYtDlp, getYtDlpDiagnostics } from "./services/ytdlp.js";
import { checkFfmpeg } from "./services/ffmpeg.js";

const PORT = readPort(process.env.PORT, 3000);

// ─── Start ───────────────────────────────────────────────────────────────────

async function main() {
  // Check prerequisites on startup
  const ytDlpOk = checkYtDlp();
  const ffmpegOk = checkFfmpeg();
  const ytDlp = getYtDlpDiagnostics();

  console.log("╔══════════════════════════════════════════╗");
  console.log("║        NEXUS CONVERTER - API SERVER       ║");
  console.log("╚══════════════════════════════════════════╝");
  console.log(`  Port:        ${PORT}`);
  console.log(`  yt-dlp:      ${ytDlpOk ? ytDlp.version ?? "✅" : "❌"}`);
  console.log(`  Deno:        ${ytDlp.jsRuntime ? "✅" : "❌"}`);
  console.log(`  FFmpeg:      ${ffmpegOk ? "✅" : "❌"}`);
  console.log(`  TMP_DIR:     ${process.env.TMP_DIR || "./tmp"}`);
  console.log(`  Node.js:     ${process.version}`);
  console.log("────────────────────────────────────────────");

  if (!ffmpegOk) {
    console.warn("  ⚠️  FFmpeg n'est pas installé. https://ffmpeg.org/download.html");
  }
  for (const warning of ytDlp.warnings) {
    console.warn(`  ⚠️  ${warning.message}`);
    if (warning.command) {
      console.warn(`     Commande : ${warning.command}`);
    }
  }

  const server = app.listen(PORT, () => {
    console.log(`  🚀 Serveur démarré sur http://localhost:${PORT}`);
    console.log(`  📋 Health: http://localhost:${PORT}/api/healthz`);
    console.log("────────────────────────────────────────────");
  });

  server.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") {
      console.error(
        `\n  ❌ Le port ${PORT} est déjà utilisé.\n` +
          `     Changez PORT dans .env, ou lancez ./start.sh (choix automatique du port).\n`
      );
      process.exit(1);
    }
    console.error("Erreur du serveur:", err);
    process.exit(1);
  });
}

main().catch(console.error);

export default app;
