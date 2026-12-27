import { expect, type Page, test } from '@playwright/test'
import { login, s } from './helpers'

// Halaman daftar unit: saringan, kotak status, urutan beku, export, kolom ikut hak akses.
const rows = (page: Page) => page.locator('tbody tr')

async function openUnits(page: Page, user = 'dispatcher') {
  await login(page, user)
  await page.goto('/units')
  await expect(rows(page)).toHaveCount(35, { timeout: 30_000 })
}

test('daftar unit: 35 baris, cari, chip, buka detail', async ({ page }) => {
  await openUnits(page)
  const search = page.getByRole('searchbox', { name: 'Cari kode unit atau operator' })
  await search.fill('DT-10')
  await expect(rows(page)).toHaveCount(8)
  await search.fill('')

  await page.getByRole('button', { name: 'Hauler', exact: true }).click()
  await expect(rows(page)).toHaveCount(28)
  await page.getByRole('button', { name: 'Support', exact: true }).click()
  await expect(rows(page)).toHaveCount(7)
  await page.getByRole('button', { name: 'Semua', exact: true }).click()
  await expect(rows(page)).toHaveCount(35)

  const box = page
    .getByRole('group', { name: 'Jumlah unit per status' })
    .getByRole('button', { name: /Operasi/ })
  const n = Number((await box.locator('[data-count]').textContent())?.replace(/\D/g, ''))
  await box.click()
  await expect(box).toHaveAttribute('aria-pressed', 'true')
  await expect(rows(page)).toHaveCount(n)
  await box.click()
  await expect(rows(page)).toHaveCount(35)

  await search.fill('zzz')
  await expect(page.getByText('Tidak ada unit yang cocok', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Hapus filter' }).click()
  await expect(rows(page)).toHaveCount(35)

  await page.getByRole('link', { name: 'DT-103' }).click()
  await expect(page).toHaveURL(/\/units\/DT-103$/)
})

test('diam saat operasi: tiap baris punya alasan diam', async ({ page }) => {
  await openUnits(page)
  const chip = page.getByRole('button', { name: /^Berhenti pada saat status Operasi/ })
  await chip.click()
  await expect(chip).toHaveAttribute('aria-pressed', 'true')
  await expect(rows(page).first().or(page.getByText('Tidak ada unit yang cocok'))).toBeVisible()
  await expect(rows(page).filter({ hasNot: page.locator('[data-stop]') })).toHaveCount(0)
  await chip.click()
  await expect(rows(page)).toHaveCount(35)
})

test('urutan beku', async ({ page }) => {
  await openUnits(page)
  const hm = page.getByRole('columnheader', { name: 'HM' })
  await hm.getByRole('button').click()
  await expect(hm).toHaveAttribute('aria-sort', 'ascending')
  const top = () => rows(page).locator('th').allTextContents()
  const before = (await top()).slice(0, 10)
  await page.waitForTimeout(10_000)
  expect((await top()).slice(0, 10)).toEqual(before)
})

test('export', async ({ page }) => {
  await openUnits(page)
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Export Excel' }).click()
  expect((await download).suggestedFilename()).toMatch(/^unit-\d{4}-\d{2}-\d{2}-(DS|NS)\.xlsx$/)
})

test('detail: kolom kiri, tab, peta mini ke Site Monitor', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/units/DT-103')
  await expect(page.getByRole('heading', { name: 'DT-103', level: 1 })).toBeVisible()
  const tabs = page.getByRole('tab')
  await expect(tabs).toHaveText(['Performance', 'Fuel', 'Keselamatan', 'Perawatan', 'Riwayat'])
  const live = page.getByRole('region', { name: 'Keadaan DT-103 sekarang' })
  await expect(live.getByText('HM saat breakdown terakhir', { exact: true })).toBeVisible()

  await expect(page.getByRole('button', { name: 'Shift ini', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('button', { name: 'Rentang tanggal' }).click()
  await page.getByRole('button', { name: 'Kemarin', exact: true }).click()
  await expect(page).toHaveURL(/period=custom&fromAt=.+&toAt=/)
  await expect(page.getByRole('button', { name: /sampai/ })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Hari ini', exact: true }).click()
  await expect(page).toHaveURL(/period=today/)
  await expect(page).not.toHaveURL(/fromAt/)

  const mini = page.getByRole('link', { name: 'Buka DT-103 di Site Monitor' })
  await expect(mini).toHaveAttribute('href', s('/live?unit=DT-103'))
  await mini.click()
  await expect(page.getByRole('region', { name: 'Detail DT-103' })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'Mengikuti' })).toHaveAttribute('aria-pressed', 'true')
})

test('unit tidak ada', async ({ page }) => {
  await login(page, 'dispatcher')
  for (const path of ['/units/XX-999', '/units/xx-1']) {
    await page.goto(path)
    await expect(page.getByText('Unit tidak ditemukan')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Kembali ke daftar unit' })).toHaveAttribute(
      'href',
      s('/units'),
    )
  }
  await expect(page).toHaveTitle(/^Unit tidak ditemukan/)
})

test('tab ikut hak akses', async ({ page }) => {
  await login(page, 'maintenance')
  await page.goto('/units/DT-103?tab=kinerja')
  await expect(page.getByRole('tab')).toHaveText(['Fuel', 'Perawatan', 'Riwayat'])
  await expect(page.getByRole('tab', { name: 'Fuel' })).toHaveAttribute('aria-selected', 'true')
  expect((await page.request.get(s('/api/units/DT-103/performance?period=shift'))).status()).toBe(403)
  expect((await page.request.get(s('/api/units/DT-103/fuel?period=foo'))).status()).toBe(400)
  expect((await page.request.get(s('/api/units/DT-999/fuel'))).status()).toBe(404)
})

test('tab kinerja dan fuel tampil tanpa error', async ({ page }) => {
  await login(page, 'dispatcher')
  const panel = page.getByRole('tabpanel')
  await page.goto('/units/DT-103?tab=kinerja&period=7d')
  await expect(panel.getByText('PA', { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(panel.getByText('Rit/jam')).toBeVisible()
  await expect(panel.getByRole('alert')).toHaveCount(0)

  await page.getByRole('tab', { name: 'Fuel' }).click()
  await expect(panel.getByText('L/jam', { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(panel.getByRole('alert')).toHaveCount(0)

  await page.goto('/units/DZ-01?tab=kinerja')
  await expect(panel.getByText('PA', { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('Antre muat')).toHaveCount(0)
})

test('tab keselamatan dan perawatan tampil tanpa error', async ({ page }) => {
  await login(page, 'dispatcher')
  const panel = page.getByRole('tabpanel')
  await page.goto('/units/DT-103?tab=keselamatan&period=30d')
  await expect(panel.getByText('Overspeed', { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(panel.getByRole('alert')).toHaveCount(0)

  await page.getByRole('tab', { name: 'Perawatan' }).click()
  await expect(panel.getByText('MTBF', { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(
    panel
      .getByRole('columnheader', { name: 'HM saat breakdown dilaporkan' })
      .or(panel.getByText('Belum ada breakdown'))
      .first(),
  ).toBeVisible()
  await expect(panel.getByRole('alert')).toHaveCount(0)
})

test('peta live: Buka detail', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/live')
  await page
    .getByRole('region', { name: 'Armada' })
    .getByRole('button', { name: /DT-103/ })
    .click()
  const detail = page.getByRole('region', { name: 'Detail DT-103' })
  await expect(detail.getByRole('button', { name: 'Riwayat' })).toHaveCount(0)
  await detail.getByRole('link', { name: 'Buka detail' }).click()
  await expect(page).toHaveURL(/\/units\/DT-103$/)
})

test('tab riwayat: Kemarin', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/units/DT-103?tab=riwayat')
  const panel = page.getByRole('tabpanel')
  await expect(panel.getByText('Status per hari')).toBeVisible({ timeout: 30_000 })

  const kemarin = page.waitForResponse((r) => r.url().includes('/history?period=custom&fromAt=') && r.ok())
  await page.getByRole('button', { name: 'Rentang tanggal' }).click()
  await page.getByRole('button', { name: 'Kemarin', exact: true }).click()
  await kemarin
  await expect(panel.getByText(/per jam operasi/)).toBeVisible()
  expect((await page.request.get(s('/api/units/DT-103/history?period=yesterday'))).status()).toBe(200)

  // kartu terakhir di baris pertama menempel ke tepi kanan grid (tidak ada ruang kosong)
  const gap = await panel
    .locator('div.grid')
    .first()
    .evaluate((g) => {
      const box = g.getBoundingClientRect()
      const cards = [...g.children].map((c) => c.getBoundingClientRect())
      const firstRow = cards.filter((c) => Math.abs(c.top - (cards[0]?.top ?? 0)) < 2)
      return box.right - Math.max(...firstRow.map((c) => c.right))
    })
  expect(gap).toBeLessThan(2)
})

test('kolom ikut hak akses', async ({ page }) => {
  await openUnits(page, 'maintenance')
  await expect(page.getByRole('columnheader', { name: 'Fuel shift' })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Produksi' })).toHaveCount(0)
  // tinggalkan halaman dulu: tanpa sesi ia pindah sendiri ke /login dan membatalkan goto berikutnya
  await page.goto('about:blank')
  await page.context().clearCookies({ name: 'fms_session' })
  await openUnits(page, 'safety')
  await expect(page.getByRole('columnheader', { name: 'Fuel shift' })).toHaveCount(0)
  await expect(page.getByRole('columnheader', { name: 'Produksi' })).toHaveCount(0)
})
