# ─── Stage 1: Build ────────────────────────────────────────────────────────────
FROM node:20-alpine AS builder

# Install pnpm (same version as the project) + bash (for postinstall scripts)
# build-base + python3 are needed to compile better-sqlite3
RUN npm install -g pnpm@9.15.9 && apk add --no-cache bash build-base python3

WORKDIR /app

# Copy monorepo config
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./

# Copy libs
COPY lib/env-config ./lib/env-config/
COPY lib/api-zod ./lib/api-zod/
COPY lib/api-client-react ./lib/api-client-react/
COPY lib/api-spec ./lib/api-spec/

# Copy artifacts
COPY artifacts/api-server ./artifacts/api-server/
COPY artifacts/media-converter ./artifacts/media-converter/

# Install dependencies
RUN pnpm install --no-frozen-lockfile

# Build shared libs
RUN pnpm --filter @workspace/env-config run build
RUN pnpm --filter @workspace/api-zod run build
RUN pnpm --filter @workspace/api-client-react run build

# Build server
RUN pnpm --filter @workspace/api-server run build

# Build frontend
RUN pnpm --filter @workspace/media-converter run build

# ─── Stage 2: Production ──────────────────────────────────────────────────────
FROM node:20-alpine

# deno: JavaScript runtime used by yt-dlp to solve YouTube challenges
RUN apk add --no-cache ffmpeg python3 py3-pip deno build-base
RUN pip3 install --break-system-packages yt-dlp

# Install pnpm (same version as the project)
RUN npm install -g pnpm@9.15.9

WORKDIR /app

# Copy production artifacts
COPY --from=builder /app/artifacts/api-server/dist ./artifacts/api-server/dist
COPY --from=builder /app/artifacts/api-server/package.json ./artifacts/api-server/package.json
COPY --from=builder /app/artifacts/media-converter/dist ./artifacts/media-converter/dist

# Copy libs
COPY --from=builder /app/lib/env-config/dist ./lib/env-config/dist
COPY --from=builder /app/lib/env-config/package.json ./lib/env-config/package.json
COPY --from=builder /app/lib/api-zod/dist ./lib/api-zod/dist
COPY --from=builder /app/lib/api-zod/package.json ./lib/api-zod/package.json
COPY --from=builder /app/lib/api-client-react/dist ./lib/api-client-react/dist
COPY --from=builder /app/lib/api-client-react/package.json ./lib/api-client-react/package.json

# Copy root config
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

# Install production dependencies only
RUN pnpm install --prod --no-frozen-lockfile

# Create tmp and data directories
RUN mkdir -p /app/tmp /app/data

ENV NODE_ENV=production
ENV PORT=3000
ENV TMP_DIR=/app/tmp
ENV DB_PATH=/app/data/nexus.db

EXPOSE 3000

CMD ["node", "artifacts/api-server/dist/index.js"]
