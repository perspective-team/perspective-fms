# syntax=docker/dockerfile:1
# Image produksi @fms/simulator: bundle esbuild + dependency produksi saja. Build dari root repo (lihat docker-compose.yml).
FROM node:24-alpine AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true npm_config_store_dir=/pnpm/store
RUN corepack enable
WORKDIR /repo

FROM base AS build
# Store pnpm di cache mount BuildKit (dipakai bareng 3 image, awet antar build), jadi paket tidak diunduh ulang
# walau lockfile berubah. --prefer-offline: kalau cache mount dibersihkan, paket yang hilang diunduh lagi.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN --mount=type=cache,id=fms-pnpm-store,target=/pnpm/store pnpm fetch
COPY . .
RUN --mount=type=cache,id=fms-pnpm-store,target=/pnpm/store pnpm install --prefer-offline --frozen-lockfile --filter @fms/simulator... --filter perspective-fms
RUN --mount=type=cache,id=fms-pnpm-store,target=/pnpm/store pnpm --filter @fms/simulator build \
 && pnpm --filter @fms/simulator deploy --prod --legacy /out \
 && cp -r apps/simulator/dist /out/dist

FROM node:24-alpine AS runtime
ENV NODE_ENV=production FMS_ROOT=/app TZ=UTC
WORKDIR /app
COPY --from=build /out/package.json ./package.json
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/dist ./dist
COPY data ./data
USER node
CMD ["node", "--enable-source-maps", "dist/main.js"]
