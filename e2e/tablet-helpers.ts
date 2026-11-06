import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, type Page } from '@playwright/test'

// Helper bersama spec tablet: pairing unit, masuk dengan PIN, isi P2H, mulai kerja.
const { password_demo } = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../data/master/users.json'), 'utf8'),
) as { password_demo: string }

export const PASSWORD = password_demo
export const ORIGIN = 'http://localhost:3200'

export type Lang = 'id' | 'en'

const TEXT = {
  id: { pairTitle: 'Pasang tablet ke unit', allSafe: 'Semua aman', start: 'Mulai kerja' },
  en: { pairTitle: 'Pair tablet with unit', allSafe: 'All safe', start: 'Start work' },
} as const

/** Buka /tablet, pilih unit, masuk sebagai operator pertama (PIN 1234), isi P2H aman, HM awal = HM terakhir. Mengembalikan HM awal. */
export async function startTabletShift(page: Page, unit: string, lang: Lang = 'id'): Promise<number> {
  const t = TEXT[lang]
  if (lang === 'en') await page.context().addCookies([{ name: 'fms_lang', value: 'en', url: ORIGIN }])
  await page.goto('/tablet')
  await expect(page.getByText(t.pairTitle)).toBeVisible()
  await page.getByRole('button', { name: new RegExp(unit) }).click()
  await page
    .locator('button[aria-pressed]')
    .filter({ hasText: /operator/i })
    .first()
    .click()
  for (const d of '1234') await page.getByRole('button', { name: d, exact: true }).click()
  await page.getByRole('button', { name: t.allSafe }).click()
  // HM awal wajib dan tidak boleh di bawah HM terakhir unit: pakai petunjuk dari state tablet
  const lastHm = await page.evaluate(async () => {
    const r = await fetch('/api/tablet/state')
    return r.ok ? ((await r.json()).data?.p2h?.lastHm ?? 0) : 0
  })
  const start = Math.ceil(lastHm)
  await page.locator('#p2h-hm').fill(String(start))
  await page.getByRole('button', { name: t.start, exact: true }).click()
  return start
}

/** Tunggu layar utama tablet (tombol Shift selesai di bar atas ada) lalu akui banner broadcast lama (isinya teks bebas dispatcher). */
export async function waitTabletMain(page: Page, endShiftLabel: string) {
  await expect(page.getByRole('button', { name: new RegExp(`^${endShiftLabel}`) })).toBeVisible({
    timeout: 30_000,
  })
  const ack = page.getByRole('button', { name: /^(Mengerti|Understood)$/ }).first()
  for (let i = 0; i < 10 && (await ack.isVisible()); i++) {
    await ack.click().catch(() => {})
    await page.waitForTimeout(250)
  }
}

/** Tutup sesi tablet lewat jalur teknis (tahan unit). Aman dipanggil walau sesi sudah tutup. */
export async function releaseTablet(page: Page) {
  await page
    .context()
    .request.post('/api/tablet/logout')
    .catch(() => {})
}
