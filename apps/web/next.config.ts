import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadRootEnv } from '@fms/shared/config'
import type { NextConfig } from 'next'

// Satu file .env di root repo untuk semua app.
loadRootEnv()

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

const nextConfig: NextConfig = {
  output: 'standalone',
  outputFileTracingRoot: repoRoot,
  transpilePackages: ['@fms/domain', '@fms/shared', '@fms/db'],
  serverExternalPackages: ['pino', 'ioredis', 'postgres', 'bcryptjs', 'exceljs'],
  typedRoutes: true,
  poweredByHeader: false,
  reactStrictMode: true,
  allowedDevOrigins: ['*.local', '192.168.*.*', '10.*.*.*', '172.*.*.*'],
  // proxy.ts memotong body di 10 MB tanpa error: DXF desain boleh 20 MB (overlay.schema.ts) ditambah ruang multipart
  experimental: { proxyClientMaxBodySize: '22mb' },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self)' },
        ],
      },
      {
        source: '/map/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=86400' }],
      },
    ]
  },
}

export default nextConfig
