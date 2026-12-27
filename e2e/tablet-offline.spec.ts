import { expect, test } from '@playwright/test'
import { pairAndLogin, releaseTablet, startTabletShift, waitLive, waitTabletMain } from './tablet-helpers'

// Tablet tanpa sinyal (rancangan 24 Des): speed dan posisi tidak tampil seolah live, isian P2H tidak hilang.
// Membuka halaman tanpa koneksi memang gagal (belum ada service worker), jadi tidak dites di sini.
const UNIT = 'DT-303'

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

test(`${UNIT}: laporan saat putus menunggu di antrean, lalu terkirim sekali sesudah tersambung`, async ({
  page,
  context,
}) => {
  test.setTimeout(240_000)
  await startTabletShift(page, UNIT)
  await waitTabletMain(page, 'Shift selesai')
  await waitLive(page, 'standby', 'S06')
  await page.getByRole('button', { name: 'Mulai kerja', exact: true }).click()
  await waitLive(page, 'operating')
  await expect(page.getByText('Connected', { exact: true })).toBeVisible({ timeout: 30_000 })

  await context.setOffline(true)
  await expect(page.getByRole('alert').filter({ hasText: 'Koneksi putus sejak' })).toBeVisible({
    timeout: 30_000,
  })
  const bar = page.getByTestId('tablet-queue')

  // pesan cepat boleh menunggu, pesan ketikan tidak
  await page.getByRole('button', { name: /^Chat/ }).click()
  await expect(page.getByLabel('Tulis pesan')).toHaveCount(0)
  await page.getByRole('button', { name: 'Antre lama di loading' }).click()
  await expect(page.getByRole('dialog').getByText('Belum terkirim', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Tutup' }).click()
  await expect(bar).toContainText('Belum terkirim (1)')

  await page.getByRole('button', { name: 'Laporan Event' }).click()
  await page.getByRole('button', { name: 'Isi fuel' }).first().click()
  await expect(bar).toContainText('Belum terkirim (2)')

  await context.setOffline(false)
  await expect(bar).toHaveCount(0, { timeout: 60_000 })
  await waitLive(page, 'delay')
  await page.getByRole('button', { name: /^Chat/ }).click()
  await expect(page.getByRole('dialog').getByText('Antre lama di loading').first()).toBeVisible()
  await expect(page.getByRole('dialog').getByText('Belum terkirim', { exact: true })).toHaveCount(0)
})

test(`${UNIT}: breakdown saat putus bilang control room belum tahu`, async ({ page, context }) => {
  test.setTimeout(240_000)
  await startTabletShift(page, UNIT)
  await waitTabletMain(page, 'Shift selesai')
  await waitLive(page, 'standby', 'S06')
  await page.getByRole('button', { name: 'Mulai kerja', exact: true }).click()
  await waitLive(page, 'operating')

  // breakdown sungguhan tidak dikirim: antreannya dibuang sebelum sinyal kembali, supaya unit tidak rusak di tes lain
  await context.setOffline(true)
  await expect(page.getByRole('alert').filter({ hasText: 'Koneksi putus sejak' })).toBeVisible({
    timeout: 30_000,
  })
  await page.getByRole('button', { name: 'Laporan Event' }).click()
  await page.getByRole('button', { name: 'Lapor breakdown' }).click()
  await page.locator('#bd-note').fill('ban kanan bocor')
  await page.getByRole('button', { name: 'Kirim laporan breakdown' }).click()
  await expect(page.getByTestId('tablet-queue')).toContainText('Control room BELUM tahu, pakai radio')
  await page.getByTestId('tablet-queue').click()
  await expect(page.getByRole('dialog').getByText('Breakdown: ban kanan bocor')).toBeVisible()
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage))
      if (k.startsWith('fms.tablet.queue')) localStorage.removeItem(k)
  })
})
