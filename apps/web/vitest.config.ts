import { defineProject } from 'vitest/config'

export default defineProject({
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  test: {
    name: 'web',
    environment: 'node',
    include: ['src/**/*.test.ts'],
    setupFiles: ['./src/server/test-site.ts'],
    // 5 detik bawaan habis duluan: tes memakai Postgres dan bcrypt sungguhan, dan yang pertama menunggu modul dimuat
    testTimeout: 30_000,
  },
})
