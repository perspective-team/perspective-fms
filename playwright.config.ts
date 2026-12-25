import { defineConfig, devices } from '@playwright/test'
import { BASE_URL, E2E_SITE } from './e2e/helpers'

// E2E smoke test. Butuh app jalan (make dev atau make up) dengan data seed dan Demo Panel aktif.
export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  outputDir: 'output/e2e',
  use: {
    baseURL: BASE_URL,
    // site terakhir = site yang dites, supaya `goto('/live')` dan panggilan API memakai site yang sama
    storageState: {
      cookies: [
        {
          name: 'fms_last_site',
          value: E2E_SITE,
          domain: new URL(BASE_URL).hostname,
          path: '/',
          expires: -1,
          httpOnly: true,
          secure: false,
          sameSite: 'Lax',
        },
      ],
      origins: [],
    },
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
    viewport: { width: 1600, height: 960 },
    launchOptions: { args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] },
  },
})
