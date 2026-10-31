# syntax=docker/dockerfile:1
# Image produksi @fms/simulator: bundle esbuild + dependency produksi saja. Build dari root repo (lihat docker-compose.yml).
FROM node:24-alpine AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /repo

FROM base AS build
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter @fms/simulator... --filter perspective-fms
RUN pnpm --filter @fms/simulator build \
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
