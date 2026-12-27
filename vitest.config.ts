import { defineConfig } from 'vitest/config'

// Tes database butuh satu site. Cuma untuk tes: di aplikasi tidak ada site bawaan. Redis 15 khusus tes
process.env.FMS_SITE ||= 'bka'
process.env.FMS_REDIS_DB ||= '15'

export default defineConfig({
  test: {
    projects: ['packages/*', 'apps/*'],
  },
})
