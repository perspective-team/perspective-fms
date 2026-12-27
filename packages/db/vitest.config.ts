import { defineProject } from 'vitest/config'

export default defineProject({
  test: { name: 'db', environment: 'node', passWithNoTests: true, testTimeout: 30_000 },
})
