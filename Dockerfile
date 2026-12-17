# syntax=docker/dockerfile:1
# Monochord: multi-stage image for self-hosting (Dokploy, plain Docker).
# Build: docker build -t monochord .
# Run:   see docs/self-hosting.md (docker run or docker compose)

FROM node:22-alpine AS base
RUN apk add --no-cache libc6-compat
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# 1. Dependencies
FROM base AS deps
# better-sqlite3 has no prebuilt binary for every Node / musl pair and then
# compiles from source: give it a toolchain here (this stage is thrown away,
# the runtime image stays small).
RUN apk add --no-cache python3 make g++
COPY package.json package-lock.json ./
RUN npm ci

# 2. Build
FROM base AS builder
# The image is generic: nothing deployment-specific is baked in at build
# time. Site URL, owner and secrets are all read from the runtime env.
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# 3. Runtime
FROM base AS runner
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    DATA_DIR=/data
RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs \
 && mkdir -p /data && chown nextjs:nodejs /data
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
USER nextjs
VOLUME ["/data"]
EXPOSE 3000
# /api/health makes no external call, so ListenBrainz or MusicBrainz
# being down never marks the container unhealthy.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
CMD ["node", "server.js"]
