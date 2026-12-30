import { createRequire } from 'node:module'
import { expect, test } from '@playwright/test'
import { login, s } from './helpers'

const ExcelJS = createRequire(new URL('../apps/web/package.json', import.meta.url))(
  'exceljs',
) as typeof import('../apps/web/node_modules/exceljs')

// Export Excel Fleet Update dan Operator: isi file ikut filter dan pencarian di layar.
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

test('Export Excel Fleet Update dan Operator sama dengan yang tampil', async ({ page }) => {
  await login(page, 'admin')

  await page.goto(s('/operators'))
  await page.getByPlaceholder('Cari nama, NIK, atau unit').fill('crew a')
  const cards = page.getByRole('list', { name: 'Daftar operator' }).getByRole('listitem')
  await expect(cards.first()).toBeVisible({ timeout: 60_000 })
  let download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Export Excel' }).click()
  let file = await download
  expect(file.suggestedFilename()).toMatch(/^operator-\d{4}-\d{2}-\d{2}\.xlsx$/)
  const ops = await rows(await file.path())
  const all = (await (await page.request.get(s('/api/operators'))).json()).data as { crew: string }[]
  expect(ops).toHaveLength(all.filter((o) => o.crew === 'A').length)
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
})
