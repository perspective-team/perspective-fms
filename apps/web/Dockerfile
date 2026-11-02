# syntax=docker/dockerfile:1
# Image produksi @fms/web: Next.js standalone. Build dari root repo (lihat docker-compose.yml).
FROM node:24-alpine AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true npm_config_store_dir=/pnpm/store NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo

FROM base AS build
# Store pnpm di cache mount BuildKit (dipakai bareng 3 image, awet antar build), jadi paket tidak diunduh ulang
# walau lockfile berubah. --prefer-offline: kalau cache mount dibersihkan, paket yang hilang diunduh lagi.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN --mount=type=cache,id=fms-pnpm-store,target=/pnpm/store pnpm fetch
COPY . .
RUN --mount=type=cache,id=fms-pnpm-store,target=/pnpm/store pnpm install --prefer-offline --frozen-lockfile --filter @fms/web... --filter perspective-fms
# cache Turbopack (.next/cache) disimpan antar build: build berikutnya cuma mengompilasi ulang yang berubah
RUN --mount=type=cache,id=fms-web-next-cache,target=/repo/apps/web/.next/cache pnpm --filter @fms/web build

FROM node:24-alpine AS runtime
ENV NODE_ENV=production FMS_ROOT=/app TZ=UTC NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
COPY data ./data
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
CMD ["node", "apps/web/server.js"]
