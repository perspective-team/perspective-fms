import { createRequire } from 'node:module'
import { expect, test } from '@playwright/test'
import { login, pickOption, s } from './helpers'

const ExcelJS = createRequire(new URL('../apps/web/package.json', import.meta.url))(
  'exceljs',
) as typeof import('../apps/web/node_modules/exceljs')

// Export Excel: isi file ikut filter dan pencarian di layar, Koreksi memuat semua tab satu shift.
test.setTimeout(120_000)

async function rows(path: string | null): Promise<string[][]> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(path as string)
  const out: string[][] = []
  wb.worksheets[0]?.eachRow((r, n) => {
    if (n > 4) out.push((r.values as unknown[]).slice(1).map((v) => String(v ?? '')))
  })
  return out
}

test('Export Excel Operator, Fleet Update, dan Unit sama dengan yang tampil', async ({ page }) => {
  await login(page, 'admin')

  await page.goto(s('/operators'))
  const cards = page.getByRole('list', { name: 'Daftar operator' }).getByRole('listitem')
  await expect(cards.first()).toBeVisible({ timeout: 60_000 })
  await pickOption(page.getByRole('combobox', { name: 'Filter crew' }), 'Crew A')
  let download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Export Excel' }).click()
  let file = await download
  expect(file.suggestedFilename()).toMatch(/^operator-\d{4}-\d{2}-\d{2}\.xlsx$/)
  const ops = await rows(await file.path())
  const all = (await (await page.request.get(s('/api/operators'))).json()).data as { crew: string }[]
  expect(ops).toHaveLength(all.filter((o) => o.crew === 'A').length)
  expect(new Set(ops.map((r) => r[3]))).toEqual(new Set(['A']))
  await page.screenshot({ path: 'output/screenshots/e2e-export-operators.png' })

  await page.goto(s('/alerts'))
  await page.getByRole('button', { name: 'Semua', exact: true }).click()
  await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: 60_000 })
  download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Export Excel' }).click()
  file = await download
  expect(file.suggestedFilename()).toMatch(/^alert-\d{4}-\d{2}-\d{2}\.xlsx$/)
  expect((await rows(await file.path())).length).toBeGreaterThanOrEqual(
    await page.locator('tbody tr').count(),
  )
  await page.screenshot({ path: 'output/screenshots/e2e-export-alerts.png' })

  await page.goto(s('/units'))
  await page.getByRole('searchbox', { name: 'Cari kode unit atau operator' }).fill('DT-10')
  await expect(page.locator('tbody tr')).toHaveCount(8, { timeout: 60_000 })
  download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Export Excel' }).click()
  const units = (await rows(await (await download).path())).map((r) => r[0])
  expect(units).toEqual(
    await page.locator('tbody tr th').evaluateAll((e) => e.map((x) => x.textContent?.match(/DT-\d+/)?.[0])),
  )
  await page.screenshot({ path: 'output/screenshots/e2e-export-units.png' })
})

test('Export Excel Koreksi & tutup shift: shift yang dipilih, satu sheet per tab', async ({ page }) => {
  await login(page, 'admin')
  await page.goto(s('/cutover'))
  await expect(page.getByRole('tab', { name: 'Per unit' })).toBeVisible({ timeout: 60_000 })
  // shift terbaru yang punya ritase, supaya yang dibandingkan bukan 0 dengan 0
  type Shift = { shiftDate: string; shiftCode: string }
  const { shifts } = (await (await page.request.get(s('/api/cutover/shifts'))).json()).data as {
    shifts: Shift[]
  }
  let index = -1
  for (const [i, x] of shifts.entries()) {
    const res = await page.request.get(s(`/api/cutover?shiftDate=${x.shiftDate}&shiftCode=${x.shiftCode}`))
    if ((await res.json()).data.trips.length > 0) {
      index = i
      break
    }
  }
  expect(index, 'butuh satu shift yang ada ritasenya (make seed)').toBeGreaterThanOrEqual(0)
  await page.getByRole('combobox', { name: 'Shift' }).click()
  await page.getByRole('option').nth(index).click()
  await expect(page.locator('dl dd').first()).not.toHaveText('0')
  const tabs = await page.getByRole('tab').allTextContents()
  const count = Number(
    (await page.locator('dl div').first().locator('dd').textContent())?.replaceAll('.', '') ?? Number.NaN,
  )
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Export Excel' }).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/^koreksi-shift-\d{4}-\d{2}-\d{2}-(DS|NS)\.xlsx$/)
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile((await file.path()) as string)
  expect(wb.worksheets.map((w) => w.name)).toEqual(tabs)
  const total = (await rows(await file.path())).reduce((a, r) => a + Number(r[2] || 0), 0)
  expect(total).toBe(count)
  expect(count).toBeGreaterThan(0)
  await page.screenshot({ path: 'output/screenshots/e2e-export-koreksi.png' })
})

test('Export Excel Safety ikut filter di layar', async ({ page }) => {
  const errors: string[] = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await login(page, 'admin')
  await page.goto(s('/safety'))
  const table = page.getByRole('region', { name: 'Kejadian overspeed' }).locator('tbody tr')
  await expect(table.first()).toBeVisible({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Ringan' }).click()
  const unit = ((await table.first().locator('td').nth(1).textContent()) ?? '').trim()
  await page.getByRole('searchbox', { name: 'Cari operator, unit, atau lokasi' }).fill(unit)
  await expect(table.first()).toContainText(unit)
  const shown = await table.count()
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Export Excel' }).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/^safety-\d{4}-\d{2}-\d{2}\.xlsx$/)
  const out = await rows(await file.path())
  expect(out).toHaveLength(shown)
  expect(new Set(out.map((r) => `${r[1]} ${r[7]}`))).toEqual(new Set([`${unit} Ringan`]))
  expect(errors.filter((e) => /hydrat/i.test(e))).toEqual([])
  await page.screenshot({ path: 'output/screenshots/e2e-export-safety.png' })
})

test('Export Excel Performance mbma ikut tab kelompok dan tahun yang dipilih', async ({ page }) => {
  await login(page, 'admin')
  await page.goto('/mbma/performance')
  await pickOption(page.getByRole('combobox', { name: 'Tahun plan' }), '2026')
  await page.getByRole('tab', { name: 'Hauling eksternal' }).click()
  const months = page.getByRole('region', { name: 'Plan vs aktual 12 bulan' })
  await expect(months.getByText('Hauling eksternal, 2026')).toBeVisible({ timeout: 60_000 })
  const plan = (await months.locator('tbody tr td:nth-child(2)').allTextContents()).map((t) =>
    t === '-' ? '' : t.replaceAll('.', ''),
  )
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Export Excel' }).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/^performance-\d{4}-\d{2}-\d{2}\.xlsx$/)
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile((await file.path()) as string)
  const sheet = wb.getWorksheet('Plan vs aktual 12 bulan')
  const got = Array.from({ length: 12 }, (_, i) => sheet?.getRow(5 + i))
  expect(new Set(got.map((r) => r?.getCell(1).value))).toEqual(new Set(['Hauling eksternal']))
  // Excel menyimpan angka aslinya, layar membulatkan
  const tons = got.map((r) => r?.getCell(3).value)
  expect(tons.map((v) => (v == null ? '' : String(Math.round(Number(v)))))).toEqual(plan)
  await page.screenshot({ path: 'output/screenshots/e2e-export-performance.png' })
})
