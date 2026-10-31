# syntax=docker/dockerfile:1
# Image produksi @fms/worker: bundle esbuild + dependency produksi saja. Build dari root repo (lihat docker-compose.yml).
FROM node:24-alpine AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /repo

FROM base AS build
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter @fms/worker... --filter perspective-fms
RUN pnpm --filter @fms/worker build \
 && pnpm --filter @fms/worker deploy --prod --legacy /out \
 && cp -r apps/worker/dist /out/dist

FROM node:24-alpine AS runtime
ENV NODE_ENV=production FMS_ROOT=/app TZ=UTC
WORKDIR /app
COPY --from=build /out/package.json ./package.json
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/dist ./dist
COPY data ./data
USER node
CMD ["node", "--enable-source-maps", "dist/main.js"]
