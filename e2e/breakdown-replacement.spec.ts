import { type APIRequestContext, expect, test } from '@playwright/test'
import { login, PASSWORD, s } from './helpers'

// Unit breakdown di MF + Cari pengganti truk (docs/superpowers/specs/2026-11-08-breakdown-replacement-design.md).
// Bagian excavator dibuang 9 Des 2026: excavator tidak dipantau lagi, fleet dikunci front.
const SHOTS = 'output/screenshots'

/** Breakdown lewat API dispatcher, tunggu worker menjadikan status unit Breakdown (kandidat bisa dihitung). */
async function breakdown(req: APIRequestContext, unitId: string): Promise<number> {
  const res = await req.post(s('/api/breakdowns'), { data: { unitId, categoryCode: 'B03' } })
  expect(res.status(), await res.text()).toBe(201)
  const id = ((await res.json()) as { data: { id: number } }).data.id
  return id
}

test.describe
  .serial('Unit breakdown dan Cari pengganti truk', () => {
    test.use({ viewport: { width: 1280, height: 800 } })

    // tiap tes mulai dari demo reset, jadi satu tes bisa dijalankan sendiri (--grep)
    test.beforeEach(async ({ request }) => {
      await request.post('/api/auth/login', { data: { username: 'dispatcher', password: PASSWORD } })
      await request.post(s('/api/demo/speed'), { data: { paused: false, speed: 1 } })
      await request.post(s('/api/demo/reset'))
    })

    test.afterAll(async ({ request }) => {
      await request.post('/api/auth/login', { data: { username: 'dispatcher', password: PASSWORD } })
      await request.post(s('/api/demo/reset'))
    })

    test('truk breakdown: penanda di papan Dispatch, MF tanpa truk itu', async ({ page }) => {
      test.setTimeout(120_000)
      await login(page, 'dispatcher')
      await breakdown(page.request, 'DT-204')
      await page.goto('/dispatch')
      const col = page.getByRole('region', { name: 'Fleet EX-02' })
      const card = col.locator('article', { hasText: 'DT-204' })
      await expect(card.getByText('di luar hitungan match factor')).toBeVisible({ timeout: 30_000 })
      await expect(card.getByRole('button', { name: 'Cari pengganti' })).toBeVisible()
      await expect(col.getByText('MF tanpa DT-204 (breakdown)')).toBeVisible()
      // 8 dari 9 truk dihitung: 8 x 2,8 / 18,7
      await expect(col.getByText('MF 1,20', { exact: true })).toBeVisible()
      await page.screenshot({ path: `${SHOTS}/e2e-breakdown-marker.png` })
    })
  })
