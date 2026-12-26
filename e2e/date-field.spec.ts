import { expect, type Page, test } from '@playwright/test'
import { login, s } from './helpers'

// Kalender dan jam aplikasi (DateField, TimeField) di filter Rentang tanggal dan di dalam dialog.

const inset = (page: Page, name: RegExp) =>
  page.getByRole('button', { name }).evaluate((b) => {
    const r = b.getBoundingClientRect()
    const text = b.querySelector('span')?.getBoundingClientRect()
    const icon = b.querySelector('svg')?.getBoundingClientRect()
    return [(text?.left ?? 0) - r.left, r.right - (icon?.right ?? 0)].map(Math.round)
  })

for (const width of [1280, 390])
  test(`filter Rentang tanggal: kalender aplikasi, keyboard, Esc, jam (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await login(page, 'admin')
    await page.goto(s('/reports'))
    await page.getByRole('button', { name: 'Rentang tanggal', exact: true }).click()
    const from = page.getByRole('button', { name: /^Tanggal dari/ })
    const before = (await from.textContent()) ?? ''
    const [left, right] = await inset(page, /^Tanggal dari/)
    expect(left).toBe(right)

    await from.click()
    const cal = page.getByRole('dialog', { name: 'Tanggal dari' })
    await expect(cal).toBeVisible()
    await expect(cal.locator('[aria-current="date"]')).toHaveCount(1)
    const box = await cal.boundingBox()
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0)
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width)
    // Esc cuma menutup kalender
    await page.keyboard.press('Escape')
    await expect(cal).toBeHidden()
    await expect(from).toBeVisible()
    await expect(from).toHaveText(before)

    await from.click()
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('Enter')
    await expect(cal).toBeHidden()
    await expect(from).not.toHaveText(before)

    // tanggal akhir sebelum tanggal awal mati
    await from.click()
    await cal.getByRole('button', { name: 'Hari ini' }).click()
    await page.getByRole('button', { name: /^Tanggal sampai/ }).click()
    await expect(page.getByRole('button', { name: 'Bulan sebelumnya' })).toBeDisabled()
    await page.keyboard.press('Escape')

    // jam boleh diketik pendek
    const time = page.getByLabel('Jam dari')
    await time.fill('7')
    await time.blur()
    await expect(time).toHaveValue('07:00')
  })

test('jatuh tempo tindakan: kalender di dalam dialog, Esc tidak menutup dialognya', async ({ page }) => {
  await login(page, 'admin')
  await page.goto(s('/performance'))
  await page
    .getByRole('button', { name: /^Tambah tindakan untuk/ })
    .first()
    .click({ timeout: 60_000 })
  const due = page.getByRole('button', { name: /^Jatuh tempo/ })
  await due.click()
  const cal = page.getByRole('dialog', { name: 'Jatuh tempo' })
  await expect(cal).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(cal).toBeHidden()
  await expect(due).toBeVisible()
  await due.click()
  // jatuh tempo boleh di masa depan
  await cal.getByRole('button', { name: 'Bulan berikutnya' }).click()
  await cal.locator('button[aria-pressed]').nth(10).click()
  await expect(cal).toBeHidden()
  await expect(due).toBeVisible()
})
