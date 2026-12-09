<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="artifacts/media-converter/public/images/bg-geometric.png">
    <img src="artifacts/media-converter/public/images/bg-geometric.png" width="100%" alt="NEXUS CONVERTER" style="border-radius:12px;max-width:800px">
  </picture>
</p>

<h1 align="center">⚡ NEXUS CONVERTER</h1>

<p align="center">
  <strong>Application full-stack de téléchargement & conversion de médias</strong><br>
  N’importe quel site web — liens directs, pages avec vidéo intégrée, 1000+ sites connus (YouTube, TikTok, Instagram, Twitch…)
</p>

<p align="center">
  <a href="https://github.com/HiTechTN/nexus-converter/actions/workflows/ci.yml"><img src="https://github.com/HiTechTN/nexus-converter/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/HiTechTN/nexus-converter/releases"><img src="https://img.shields.io/github/v/release/HiTechTN/nexus-converter?color=e94560&label=version" alt="Release"></a>
  <a href="https://github.com/HiTechTN/nexus-converter/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?color=0f3460" alt="License"></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/node-%3E%3D18-339933?logo=node.js&logoColor=white" alt="Node"></a>
  <a href="https://pnpm.io"><img src="https://img.shields.io/badge/pnpm-%3E%3D8-F69220?logo=pnpm&logoColor=white" alt="pnpm"></a>
  <a href="https://hitechtn.github.io/nexus-converter"><img src="https://img.shields.io/badge/landing%20page-github%20pages-2ea44f" alt="Landing Page"></a>
  <a href="https://github.com/HiTechTN/nexus-converter/pkgs/container/nexus-converter"><img src="https://img.shields.io/badge/docker-ghcr.io-2496ED?logo=docker&logoColor=white" alt="Docker"></a>
</p>

---

## 🚀 Quick Start

```bash
# Méthode 1 — Docker (recommandé, depuis GitHub Packages)
docker run -p 80:3000 ghcr.io/hitechtn/nexus-converter:latest

# Méthode 2 — Installation automatique
curl -fsSL https://raw.githubusercontent.com/HiTechTN/nexus-converter/main/install.sh | bash
cd ~/nexus-converter && ./start.sh

# Méthode 3 — Cloner + Docker
git clone https://github.com/HiTechTN/nexus-converter.git && cd nexus-converter
docker compose up --build -d
```

> 👉 **http://localhost:3000** (Docker) ou **http://localhost:5173** (dev)
> `pnpm dev` lit `.env` et choisit des ports libres si ceux-ci sont occupés : les ports utilisés sont affichés au démarrage.

---

## ✨ Features

| | |
|---|---|
| 🌐 **Tous les sites** | 1000+ sites connus (YouTube, TikTok, Instagram…), pages web ordinaires avec vidéo/audio intégré, liens directs `.mp4/.mp3/.m3u8/.webm…` |
| 🔒 **Limite** | Les sites qui demandent une connexion (compte requis) ne peuvent pas être lus sans identifiants. Les adresses locales / privées sont refusées. |
| 📁 **Drag & Drop** | Upload de fichiers locaux |
| 🎬 **Formats** | MP4, MKV, MP3, WAV |
| 📺 **Qualité** | 480p, 720p, 1080p, 4K, Best |
| ⚡ **Progression temps réel** | Server-Sent Events (SSE) |
| 🧹 **Nettoyage auto** | Fichiers temporaires supprimés après téléchargement |
| 🎮 **Design gaming** | Interface sombre "Red Magic" |
| 🌍 **Langues** | Arabe tunisien (défaut, RTL), français, English — sélecteur en haut à droite |
| 🐧🪟🤖 **Multi-plateforme** | Linux, Windows, Android (releases) |

---

## 📦 Builds pré-packagés

Téléchargez depuis [GitHub Releases](https://github.com/HiTechTN/nexus-converter/releases) :

| Plateforme | Formats |
|---|---|
| 🐧 Linux | `.AppImage` • `.deb` • `.tar.gz` |
| 🪟 Windows | `Setup.exe` (NSIS) • `portable.exe` |
| 🤖 Android | `.apk` • `.aab` |

---

## 🏗️ Architecture

```
nexus-converter/
├── artifacts/
│   ├── api-server/          # Backend Express 5
│   │   └── src/routes/
│   │       ├── media.ts     # Routes conversion (yt-dlp + FFmpeg)
│   │       └── health.ts    # Healthcheck SSE
│   ├── media-converter/     # Frontend React + Vite + Tailwind
│   │   └── src/
│   │       ├── pages/Home.tsx
│   │       ├── hooks/use-sse.ts
│   │       └── components/GamingUI.tsx
│   ├── nexus-desktop/       # Electron shell
│   └── nexus-mobile/        # Capacitor (Android; iOS project not in the repo)
├── lib/
│   ├── api-spec/            # Contrat API OpenAPI 3.1
│   ├── api-client-react/    # Hooks React Query générés
│   └── api-zod/             # Schémas Zod
├── docs/index.html          # Landing page (GitHub Pages, arabe tunisien RTL)
├── install.sh               # Installateur automatique
├── start.sh                 # Lanceur développement
├── Dockerfile               # Multi-stage
├── docker-compose.yml
└── nginx.conf               # Proxy reverse (Docker)
```

### API Endpoints

| Méthode | Route | Description |
|---|---|---|
| `POST` | `/api/media/info` | Métadonnées d'une URL |
| `POST` | `/api/media/convert` | Démarrer conversion URL |
| `GET` | `/api/media/progress/:jobId` | Flux SSE progression |
| `GET` | `/api/media/download/:jobId` | Télécharger fichier converti |
| `POST` | `/api/media/upload` | Upload fichier local |
| `GET` | `/api/healthz` | Health check |

---

## ⚙️ Configuration

```bash
cp .env.example .env
```

| Variable | Défaut | Description |
|---|---|---|
| `PORT` | `3000` | Port API |
| `FRONTEND_PORT` | `5173` | Port frontend (dev) |
| `YTDLP_PATH` | auto | Chemin yt-dlp |
| `TMP_DIR` | `./tmp` | Dossier temporaire |
| `MAX_FILE_SIZE_MB` | `500` | Taille max upload |
| `JOBS_DIR` | `./data/jobs` | Conversions terminées (conservées après redémarrage) |
| `JOB_RETENTION_HOURS` | `1` | Durée de conservation d'une conversion terminée (heures) |
| `CONVERSION_TIMEOUT_SECONDS` | `600` | Délai max d'une conversion (secondes) |
| `MAX_CONCURRENT_CONVERSIONS` | `2` | Conversions simultanées max (les autres attendent) |

---

## 🛠️ Stack

| Couche | Technologie |
|---|---|
| **Frontend** | React 18, Vite 5, Tailwind CSS 4, Framer Motion, React Query |
| **Backend** | Node.js 22, Express 5, TypeScript |
| **Médias** | yt-dlp + FFmpeg |
| **API** | OpenAPI 3.1, Orval (codegen), Zod |
| **Desktop** | Electron + electron-builder |
| **Mobile** | Capacitor + Android SDK |
| **Monorepo** | pnpm workspaces |
| **CI/CD** | GitHub Actions |

---

## 📋 Prérequis

| Outil | Version | Installation |
|---|---|---|
| Node.js | ≥ 18 | [nodejs.org](https://nodejs.org) |
| pnpm | ≥ 8 | `npm install -g pnpm` |
| FFmpeg | Toute | [ffmpeg.org](https://ffmpeg.org) |
| yt-dlp | Récente | `pip install -U yt-dlp` |
| Deno | ≥ 2 | `curl -fsSL https://deno.land/install.sh \| sh` |
| Python 3 | ≥ 3.8 | [python.org](https://python.org) |

### Deno et YouTube

YouTube demande un défi JavaScript avant de donner certains formats.
yt-dlp le résout avec Deno. Sans Deno, le téléchargement peut marcher, mais
avec moins de formats et une qualité plus basse.

```bash
# 1. Installer Deno (dans ~/.deno/bin, sans sudo)
curl -fsSL https://deno.land/install.sh | sh -s -- -y

# 2. Mettre à jour yt-dlp (version récente = YouTube fonctionne)
python3 -m pip install --user --break-system-packages --upgrade yt-dlp

# 3. Vérifier : la ligne doit afficher "JS runtimes: deno-..."
yt-dlp -v --simulate "https://www.youtube.com/watch?v=jNQXAC9IVRw" 2>&1 | grep "JS runtimes"
```

L'API ajoute `~/.deno/bin` au PATH de yt-dlp et passe
`--remote-components ejs:github`, donc aucune variable à régler.
Cette option existe depuis yt-dlp 2025.11.12 : avec une version plus ancienne,
l'API la retire pour éviter une erreur, et le mode URL continue de marcher.

### Avertissements dans l'interface

Quand Deno manque ou quand yt-dlp est ancien, l'application affiche un
bandeau en haut de la page. Le bandeau donne la raison (moins de formats
YouTube) et la commande à lancer.

Le bouton **METTRE À JOUR LES OUTILS** lance la mise à jour sans quitter la
page. Il appelle `POST /api/tools/update`, qui met à jour yt-dlp (pip) puis
Deno (`deno upgrade`). FFmpeg reste géré par le système.

`GET /api/healthz` renvoie le même diagnostic dans `youtube.warnings`, et le
statut passe à `degraded` tant qu'un avertissement existe.
Si `JS runtimes: none` reste affiché, vérifier que `~/.deno/bin/deno` existe.
L'image Docker installe déjà Deno et un yt-dlp récent : rien à faire dans le conteneur.

### Comptes et administration

L'interface web propose une page **Connexion / Inscription**. Le jeton JWT est
conservé dans le navigateur et envoyé avec les appels à l'API.

L'API garde les comptes, les abonnements et le panneau admin :

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- `GET /api/user/profile`, `GET /api/user/downloads`
- `GET /api/admin/stats`, `GET /api/admin/users`

La base SQLite est dans `DB_PATH` (défaut `./data/nexus.db`). Le secret des
jetons est `JWT_SECRET` : changez-le en production.

Par défaut, les conversions restent ouvertes. Avec `REQUIRE_AUTH=true`,
l'interface demande une session avant la conversion et l'API limite chaque
compte gratuit à 5 conversions par jour.

### Signature Android (Google Play)

Le job Android signe l'AAB de release avec les quatre secrets GitHub
suivants. Google Play refuse un AAB non signé. Sans ces secrets, le job
produit toujours un AAB, mais il affiche un avertissement.

- `ANDROID_KEYSTORE_BASE64` : texte base64 du fichier keystore (recommandé). Le job le décode dans un fichier temporaire.
- `ANDROID_KEYSTORE_PATH` : ou bien, chemin du fichier keystore sur le runner. Un texte base64 collé par erreur dans ce secret est aussi décodé.
- `ANDROID_KEYSTORE_PASSWORD` : mot de passe du keystore
- `ANDROID_KEY_ALIAS` : nom de la clé dans le keystore
- `ANDROID_KEY_PASSWORD` : mot de passe de la clé

Le script `artifacts/nexus-mobile/scripts/check-android-signing.py` vérifie ces secrets au début du job, avant le build long : il ouvre le keystore avec `keytool` et échoue vite avec un message clair si un secret est faux ou absent. Il n'affiche jamais un mot de passe. Sans secret de signature, il affiche un avertissement et le job continue sans signature.

Le script `artifacts/nexus-mobile/scripts/apply-release-signing.py` ajoute
la configuration de signature au `build.gradle` généré. Le job vérifie
ensuite la signature de l'APK release et publie l'APK debug, l'APK release
signé et l'AAB signé.

---

## 📄 Licence

MIT — © 2025 [HiTechTN](https://github.com/HiTechTN)
