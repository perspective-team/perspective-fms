import { readFile } from 'node:fs/promises'
import { expect, type Page, test } from '@playwright/test'
import { login } from './helpers'

/** Filter waktu: buka Rentang tanggal lalu klik jalan pintas (7 hari, 30 hari, ...). */
async function pickRange(page: Page, shortcut: string) {
  await page.getByRole('button', { name: 'Rentang tanggal', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: shortcut, exact: true }).click()
  await expect(page.getByRole('button', { name: / sampai / })).toHaveAttribute('aria-pressed', 'true')
}

// Rentang tanggal: validasi akhir sesudah awal, jalan pintas langsung diterapkan dan data dimuat ulang.
test('filter waktu Rentang tanggal: validasi dan jalan pintas', async ({ page }) => {
  await login(page, 'admin')
  await page.goto('/reports')
  await expect(page.getByRole('button', { name: 'Hari ini', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.getByText(/^Periode Hari ini/)).toBeVisible({ timeout: 30_000 })

  await page.getByRole('button', { name: 'Rentang tanggal', exact: true }).click()
  const dialog = page.getByRole('dialog')
  // akhir = awal: tidak boleh
  // awal bawaan = hari ini 00.00, akhir = sekarang (tanggalnya sama)
  await dialog.getByLabel('Jam sampai').fill(await dialog.getByLabel('Jam dari').inputValue())
  await dialog.getByLabel('Jam sampai').blur()
  await expect(dialog.getByRole('alert')).toHaveText('Waktu akhir harus setelah waktu awal')
  await expect(dialog.getByRole('button', { name: 'Terapkan' })).toBeDisabled()

  const loaded = page.waitForResponse((r) => r.url().includes('period=custom') && r.status() === 200)
  await dialog.getByRole('button', { name: '7 hari', exact: true }).click()
  await loaded
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('button', { name: / sampai / })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(/^Periode .+ sampai /)).toBeVisible()
  // export ikut rentang yang sama dengan layar
  await expect(page.getByRole('link', { name: 'Export CSV' })).toHaveAttribute(
    'href',
    /period=custom&fromAt=.+&toAt=.+&format=csv/,
  )
})

// Tabel laporan di layar dibatasi 50 baris + "Tampilkan semua"; cetak/PDF tetap semua baris.
test('tabel laporan: 50 baris di layar, semua baris saat cetak', async ({ page }) => {
  await login(page, 'admin')
  await page.goto('/reports')
  await page.getByRole('button', { name: 'Overspeed', exact: true }).click()
  await pickRange(page, '30 hari')

  const section = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Kejadian overspeed' }) })
  const rows = section.locator('tbody tr')
  await expect(rows.first()).toBeVisible({ timeout: 30_000 })
  const total = await rows.count()
  test.skip(total <= 50, `butuh > 50 event overspeed di seed 30 hari, ada ${total}`)

  await expect(section.locator('tbody tr:visible')).toHaveCount(50)
  const more = section.getByRole('button', { name: `Tampilkan semua (${total})` })

  await page.emulateMedia({ media: 'print' })
  await expect(section.locator('tbody tr:visible')).toHaveCount(total)
  await expect(more).toBeHidden()
  await page.emulateMedia({ media: 'screen' })

  await more.click()
  await expect(section.locator('tbody tr:visible')).toHaveCount(total)
  await section.getByRole('button', { name: 'Tampilkan lebih sedikit' }).click()
  await expect(section.locator('tbody tr:visible')).toHaveCount(50)
})

test('laporan P2H & kesiapan kerja: tabel tampil, unduh CSV ber-BOM', async ({ page }) => {
  await login(page, 'admin')
  await page.goto('/reports')
  await page.getByRole('button', { name: 'P2H & kesiapan kerja', exact: true }).click()
  await pickRange(page, '7 hari')
  await expect(page.getByRole('heading', { name: 'Laporan P2H & Kesiapan Kerja' })).toBeVisible({
    timeout: 30_000,
  })
  await expect(page.getByRole('heading', { name: 'P2H per operator' })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Hasil P2H' })).toBeVisible()

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Export CSV' }).click(),
  ])
  expect(download.suggestedFilename()).toBe('laporan-p2h-kesiapan-kerja.csv')
  const text = await readFile(await download.path(), 'utf8')
  expect(text.charCodeAt(0)).toBe(0xfeff)
  expect(text).toContain('Hasil P2H')
  expect(text).toContain('P2H per operator')
})

// Cari + urut di semua tabel laporan (cuma di layar), kelas unit tampil sebagai label, bukan kode.
test('tabel laporan: cari, urut kolom, label kelas unit', async ({ page }) => {
  await login(page, 'admin')
  await page.goto('/reports')
  await page.getByRole('button', { name: 'Breakdown & ketersediaan', exact: true }).click()
  await pickRange(page, '7 hari')
  const section = page.locator('section').filter({ has: page.getByRole('heading', { name: 'PA per unit' }) })
  const rows = section.locator('tbody tr:visible')
  await expect(rows.first()).toBeVisible({ timeout: 30_000 })
  await expect(section.locator('tbody')).not.toContainText('dump_truck')
  await expect(section.locator('tbody')).toContainText('Dump truck')

  // urut Unit: naik lalu turun, aria-sort ikut
  const unitHead = section.getByRole('columnheader', { name: 'Unit' })
  await unitHead.getByRole('button').click()
  await expect(unitHead).toHaveAttribute('aria-sort', 'ascending')
  const asc = await rows.locator('td:first-child').allInnerTexts()
  expect(asc).toEqual([...asc].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })))
  await unitHead.getByRole('button').click()
  await expect(unitHead).toHaveAttribute('aria-sort', 'descending')
  await expect(rows.first().locator('td').first()).toHaveText(asc.at(-1) ?? '')

  // cari satu unit: cuma baris itu; cetak tetap semua baris
  const total = await section.locator('tbody tr').count()
  const search = page.getByRole('searchbox', { name: 'Cari di tabel laporan' })
  await search.fill(asc[0] ?? '')
  await expect(rows).toHaveCount(1)
  await page.emulateMedia({ media: 'print' })
  await expect(section.locator('tbody tr:visible')).toHaveCount(total)
  await page.emulateMedia({ media: 'screen' })

  await search.fill('tidak-ada-unit-ini')
  await expect(section.getByText('Tidak ada baris yang cocok', { exact: true })).toBeVisible()
  await search.fill('')
  await expect(rows).toHaveCount(Math.min(total, 50))
})

test('laporan P2H: klik baris operator membuka rincian checklist dan form bugar', async ({ page }) => {
  await login(page, 'admin')
  await page.goto('/reports')
  await page.getByRole('button', { name: 'P2H & kesiapan kerja', exact: true }).click()
  await pickRange(page, '7 hari')
  const open = page.getByRole('button', { name: /^Buka rincian P2H / }).first()
  await expect(open).toBeVisible({ timeout: 30_000 })
  // keyboard: fokus tombol nama operator lalu Enter
  await open.focus()
  await page.keyboard.press('Enter')
  const sheet = page.getByTestId('p2h-session-sheet')
  await expect(sheet.getByRole('heading', { name: 'Checklist P2H' })).toBeVisible({ timeout: 15_000 })
  await expect(sheet.getByRole('heading', { name: 'Kesiapan kerja' })).toBeVisible()
  await expect(sheet.getByText('Hasil P2H', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
})

// Jumlah jam di tabel per alasan harus sama dengan kolom Delay + Standby di tabel per kelas.
test('Jam kerja unit: jam delay dan standby per unit per alasan, jumlahnya cocok', async ({ page }) => {
  await login(page, 'admin')
  await page.goto('/reports')
  await page.getByRole('button', { name: 'Jam kerja unit', exact: true }).click()
  await pickRange(page, '7 hari')
  await expect(page.getByText('Delay dan standby per unit').first()).toBeVisible({ timeout: 60_000 })
  const href = (await page.getByRole('link', { name: 'Export CSV' }).getAttribute('href')) ?? ''
  const { sheets } = (await (await page.request.get(href.replace('format=csv', 'format=json'))).json())
    .data as {
    sheets: { name: string; rows: Record<string, number>[] }[]
  }
  const rows = (name: string) => sheets.find((x) => x.name === name)?.rows ?? []
  const idle = rows('Delay dan standby per unit').reduce((a, r) => a + (r.hours ?? 0), 0)
  const perClass = rows('Model waktu per kelas')
  expect(idle).toBeGreaterThan(0)
  // jam per kelas dibulatkan 0,1 di tiap sel
  const total = perClass.reduce((a, r) => a + (r.de ?? 0) + (r.sb ?? 0), 0)
  expect(Math.abs(idle - total)).toBeLessThan(0.1 * perClass.length + 0.5)
  await page.getByText('Delay dan standby per unit').first().scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'output/screenshots/e2e-delay-per-unit.png' })
})
