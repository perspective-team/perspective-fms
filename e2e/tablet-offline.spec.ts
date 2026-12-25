import { expect, test } from '@playwright/test'
import { pairAndLogin, releaseTablet, startTabletShift, waitLive, waitTabletMain } from './tablet-helpers'

// Tablet tanpa sinyal (rancangan 24 Des): speed dan posisi tidak tampil seolah live, isian P2H tidak hilang.
// Membuka halaman tanpa koneksi memang gagal (belum ada service worker), jadi tidak dites di sini.
const UNIT = 'DT-309'

test.afterEach(async ({ page, context }) => {
  await context.setOffline(false)
  await releaseTablet(page)
})

test(`${UNIT}: isian P2H bertahan sesudah halaman dimuat ulang`, async ({ page }) => {
  test.setTimeout(180_000)
  await pairAndLogin(page, UNIT)
  await page.getByRole('button', { name: 'Semua aman' }).click()
  await page.locator('#p2h-note').fill('bunyi aneh di kiri')
  await page.reload()
  await expect(page.locator('#p2h-note')).toHaveValue('bunyi aneh di kiri', { timeout: 60_000 })
  await expect(page.getByRole('button', { name: 'Aman', exact: true }).first()).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test(`${UNIT}: putus koneksi, speed jadi "-" dan pita putus tampil, lalu pulih sendiri`, async ({
  page,
  context,
}) => {
  test.setTimeout(180_000)
  await startTabletShift(page, UNIT)
  await waitTabletMain(page, 'Shift selesai')
  await waitLive(page, 'standby', 'S06')
  await page.getByRole('button', { name: 'Mulai kerja', exact: true }).click()
  await waitLive(page, 'operating')
  await expect(page.getByText('Connected', { exact: true })).toBeVisible({ timeout: 30_000 })

  await context.setOffline(true)
  const strip = page.getByRole('alert').filter({ hasText: 'Koneksi putus sejak' })
  await expect(strip).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('Status terakhir')).toBeVisible()
  await expect(page.getByTestId('tablet-speed')).toHaveText('-')

  await context.setOffline(false)
  await expect(strip).toHaveCount(0, { timeout: 60_000 })
  await expect(page.getByTestId('tablet-speed')).toHaveText(/^\d+$/)
})
