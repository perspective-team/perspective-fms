import { type APIRequestContext, expect, request as pwRequest, test } from '@playwright/test'
import { BASE_URL, DEVELOPER_PASSWORD, login, PASSWORD, s } from './helpers'

// Jam shift (docs/superpowers/specs/2026-11-07-jam-shift-design.md): developer mengubah jam shift,
// pratinjau, simpan, kartu Terjadwal, batal; role lain tanpa menu dan API 403.
const SHOTS = 'output/screenshots'

async function apiAs(username: string, password: string): Promise<APIRequestContext> {
  const ctx = await pwRequest.newContext({ baseURL: BASE_URL })
  const res = await ctx.post('/api/auth/login', { data: { username, password } })
  expect(res.ok()).toBe(true)
  return ctx
}

/** Batalkan perubahan terjadwal sisa tes sebelumnya (409 = tidak ada, diabaikan). */
async function cancelScheduled(ctx: APIRequestContext) {
  const res = await ctx.delete(s('/api/shifts/scheduled'))
  expect([200, 409]).toContain(res.status())
}

test.describe
  .serial('developer', () => {
    test.skip(!DEVELOPER_PASSWORD, 'Isi DEVELOPER_PASSWORD di .env supaya akun developer ada')
    test.use({ timezoneId: 'Asia/Jakarta', viewport: { width: 1280, height: 800 } })

    test.beforeAll(async () => {
      // jam simulasi diam supaya shift tidak berganti di tengah tes
      const dispatcher = await apiAs('dispatcher', PASSWORD)
      await dispatcher.post(s('/api/demo/speed'), { data: { paused: true, speed: 1 } })
      await dispatcher.dispose()
      const dev = await apiAs('developer', DEVELOPER_PASSWORD)
      await cancelScheduled(dev)
      await dev.dispose()
    })

    test.afterAll(async () => {
      const dev = await apiAs('developer', DEVELOPER_PASSWORD)
      await cancelScheduled(dev)
      await dev.dispose()
      const dispatcher = await apiAs('dispatcher', PASSWORD)
      await dispatcher.post(s('/api/demo/speed'), { data: { paused: false, speed: 1 } })
      await dispatcher.dispose()
    })

    test('ubah jam, pratinjau, simpan, lalu batalkan', async ({ page }) => {
      test.setTimeout(180_000)
      await login(page, 'developer', DEVELOPER_PASSWORD)
      await page.goto(s('/live'))

      // Jam shift = tab di Pengaturan (rail cuma menampilkan Pengaturan)
      await page
        .getByRole('navigation', { name: 'Menu utama' })
        .locator(`a[href="${s('/settings')}"]`)
        .click()
      await expect(page).toHaveURL(/\/settings/)
      const link = page
        .getByRole('navigation', { name: 'Bagian pengaturan' })
        .locator(`a[href="${s('/shifts')}"]`)
      await expect(link).toBeVisible()
      await link.click()
      // halaman /shifts bisa dikompilasi dulu di dev server
      await expect(page).toHaveURL(/\/shifts/, { timeout: 30_000 })

      // jam WITA walau browser di WIB
      const current = page.getByRole('region', { name: 'Jadwal sekarang' })
      await expect(current).toContainText(/06[.:]00/, { timeout: 60_000 })
      await expect(current).toContainText(/18[.:]00/)
      await page.screenshot({ path: `${SHOTS}/e2e-shifts-1-jadwal-sekarang.png` })

      const ds = page.getByLabel(/^Mulai Shift Siang/)
      const ns = page.getByLabel(/^Mulai Shift Malam/)
      const save = page.getByRole('button', { name: 'Simpan', exact: true })

      await ds.fill('07:10')
      await ds.press('Tab')
      await expect(page.getByText('Jam harus kelipatan 15 menit.')).toBeVisible({ timeout: 30_000 })
      await expect(ds).toHaveAttribute('aria-invalid', 'true')
      await expect(save).toBeDisabled()
      await page.screenshot({ path: `${SHOTS}/e2e-shifts-2-error.png` })

      await ds.fill('07:00')
      await ns.fill('19:00')
      await ns.press('Tab')
      // jam mulai transisi dari Date: WITA (18.00 atau 06.00), bukan WIB (17.00 atau 05.00)
      await expect(
        page.getByText(/^Berlaku mulai Shift (Malam .* 18\.00|Siang .* 06\.00)\.$/).first(),
      ).toBeVisible({ timeout: 30_000 })
      await expect(page.getByText(/13 jam/).first()).toBeVisible()
      await expect(ds).not.toHaveAttribute('aria-invalid', 'true')
      await save.scrollIntoViewIfNeeded()
      await page.screenshot({ path: `${SHOTS}/e2e-shifts-3-pratinjau.png` })

      await expect(save).toBeEnabled()
      await save.click()
      const dialog = page.getByRole('dialog')
      await expect(dialog).toContainText('Target produksi tetap per shift. Data lama tidak berubah.')
      await page.screenshot({ path: `${SHOTS}/e2e-shifts-4-konfirmasi.png` })
      await dialog.getByRole('button', { name: 'Simpan jadwal' }).click()

      const scheduled = page.getByRole('region', { name: 'Terjadwal' })
      await expect(scheduled).toBeVisible({ timeout: 30_000 })
      await scheduled.scrollIntoViewIfNeeded()
      await page.screenshot({ path: `${SHOTS}/e2e-shifts-5-terjadwal.png` })

      const res = await page.request.get(s('/api/site/shift-schedule'))
      expect(res.status()).toBe(200)
      expect(((await res.json()).data as { versions: unknown[] }).versions).toHaveLength(2)

      await scheduled.getByRole('button', { name: 'Batalkan perubahan' }).click()
      const confirm = page.getByRole('dialog')
      await expect(confirm).toContainText('Batalkan perubahan jadwal?')
      await page.screenshot({ path: `${SHOTS}/e2e-shifts-6-batal.png` })
      await confirm.getByRole('button', { name: 'Batalkan perubahan' }).click()
      await expect(scheduled).toBeHidden({ timeout: 30_000 })
      const cancelledRow = page.getByRole('row').filter({ hasText: 'Dibatalkan' }).first()
      await expect(cancelledRow).toBeVisible()
      await cancelledRow.scrollIntoViewIfNeeded()
      await page.screenshot({ path: `${SHOTS}/e2e-shifts-7-riwayat.png` })

      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    })
  })

test('role lain tidak melihat Jam shift dan API 403', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto(s('/live'))
  await expect(page.getByRole('navigation', { name: 'Menu utama' })).toBeVisible()
  await expect(page.locator(`nav a[href="${s('/shifts')}"]`)).toHaveCount(0)
  // alamat respon, bukan alamat tab: aplikasi membuang `denied` begitu pesannya tampil
  expect((await page.goto('/shifts'))?.url()).toMatch(/denied=shifts/)

  const body = { dsStart: '07:00', nsStart: '19:00', dsIshomaStart: '12:30', nsIshomaStart: '00:30' }
  expect((await page.request.get(s('/api/shifts'))).status()).toBe(403)
  expect((await page.request.post(s('/api/shifts/preview'), { data: body })).status()).toBe(403)
  expect(
    (
      await page.request.post(s('/api/shifts'), {
        data: { ...body, expectTransitionStart: '2026-11-07T10:00:00.000Z' },
      })
    ).status(),
  ).toBe(403)
  expect((await page.request.delete(s('/api/shifts/scheduled'))).status()).toBe(403)
  expect((await page.request.get(s('/api/site/shift-schedule'))).status()).toBe(200)

  // admin boleh Jam shift sejak 14 Nov
  const admin = await apiAs('admin', PASSWORD)
  expect((await admin.get(s('/api/shifts'))).status()).toBe(200)
  await admin.dispose()
})
