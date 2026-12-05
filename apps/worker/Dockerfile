# syntax=docker/dockerfile:1
# Image produksi @fms/worker: bundle esbuild + dependency produksi saja. Build dari root repo (lihat docker-compose.yml).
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
RUN --mount=type=cache,id=fms-pnpm-store,target=/pnpm/store pnpm install --prefer-offline --frozen-lockfile --filter @fms/worker... --filter perspective-fms
RUN --mount=type=cache,id=fms-pnpm-store,target=/pnpm/store pnpm --filter @fms/worker build \
 && pnpm --filter @fms/worker deploy --prod --legacy /out \
 && cp -r apps/worker/dist /out/dist

# Tes konverter peta (`make mapconv-test`): stage build (dependency dev + vitest) ditambah GDAL. Bukan target
# default, jadi image produksi tidak ikut membawanya.
FROM build AS mapconv-test
RUN apk add --no-cache gdal-tools gdal-driver-pdf gdal-driver-webp
WORKDIR /repo/apps/worker

FROM node:24-alpine AS runtime
ENV NODE_ENV=production FMS_ROOT=/app TZ=UTC
WORKDIR /app
# GDAL cuma di image ini: service `mapconv` (konversi peta dasar GeoPDF/GeoTIFF jadi tile) memakainya, tanpa internet.
RUN apk add --no-cache gdal-tools gdal-driver-pdf gdal-driver-webp
# volume `site_maps` baru ikut owner folder ini, jadi harus milik `node` sebelum dimount
RUN mkdir -p /data/site-maps && chown node:node /data/site-maps
COPY --from=build /out/package.json ./package.json
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/dist ./dist
COPY data ./data
USER node
CMD ["node", "--enable-source-maps", "dist/main.js"]
