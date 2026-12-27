import { defineProject } from 'vitest/config'

// tes yang mencoba semua kombinasi makan CPU: 5 detik bawaan habis duluan saat laptop sibuk
export default defineProject({ test: { name: 'domain', environment: 'node', testTimeout: 30_000 } })
