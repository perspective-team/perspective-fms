import { type APIRequestContext, expect, test } from '@playwright/test'
import { PASSWORD } from './helpers'

// Zona waktu SSR: satu proses web merender banyak site bersamaan. HTML mentah tidak boleh memuat jam site lain.
// Butuh site wbn (WIT) dan mbma (WITA), dan akun dispatcher di keduanya.

const PAGES = [
  'reports',
  'cameras',
  'safety',
  'maintenance',
  'attendance',
  'dispatch',
  'fuel',
  'overview',
  'performance',
]
const PAIRS = 20

/** Teks dan atribut yang dirender, tanpa skrip (muatan RSC memuat jadwal site ini sendiri). */
async function markup(request: APIRequestContext, path: string): Promise<string> {
  const res = await request.get(path)
  expect(res.status(), path).toBe(200)
  return (await res.text()).replace(/<(script|svg|style)\b[\s\S]*?<\/\1>| class="[^"]*"/g, '')
}

test.beforeEach(async ({ page }) => {
  const res = await page.request.post('/api/auth/login', {
    data: { username: 'dispatcher', password: PASSWORD },
  })
  expect(res.status()).toBe(200)
})

test('HTML pertama tanpa zona atau jam site lain', async ({ page }) => {
  for (const name of PAGES) {
    const pairs = Array.from({ length: PAIRS }, () =>
      Promise.all([markup(page.request, `/wbn/${name}`), markup(page.request, `/mbma/${name}`)]),
    )
    for (const [wbn, mbma] of await Promise.all(pairs)) {
      expect(wbn, `wbn/${name}`).not.toMatch(/\bWITA\b|\bWIB\b/)
      expect(mbma, `mbma/${name}`).not.toMatch(/\bWI[BT]\b/)
      // jam tanpa label zona juga tidak boleh: tidak kelihatan zona siapa
      for (const html of [wbn, mbma]) expect(html, name).not.toMatch(/\b\d{2}\.\d{2}\b/)
    }
  }
})

test('hydration tanpa peringatan, jam muncul di zona site', async ({ page }) => {
  const errors: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error' && /hydrat|did not match|#4(?:18|2[35])/i.test(m.text())) errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push(String(e)))
  for (const [site, zone] of [
    ['wbn', 'WIT'],
    ['mbma', 'WITA'],
  ])
    for (const name of PAGES) {
      await page.goto(`/${site}/${name}`)
      await expect(page.locator('header').getByText(zone ?? '', { exact: true })).toBeVisible()
    }
  expect(errors).toEqual([])
})
