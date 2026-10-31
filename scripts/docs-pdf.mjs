// Render dokumen HTML internal jadi PDF (A4) pakai Chromium Playwright.
// pemakaian: pnpm docs:pdf
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from '@playwright/test'

const jobs = [['docs/internal/ringkasan-tim.html', 'docs/internal/perspective-fms-ringkasan-tim.pdf']]
const browser = await chromium.launch()
for (const [src, out] of jobs) {
  const page = await browser.newPage()
  await page.goto(pathToFileURL(resolve(import.meta.dirname, '..', src)).href, { waitUntil: 'networkidle' })
  await page.evaluate(() => document.fonts.ready)
  await page.pdf({
    path: resolve(import.meta.dirname, '..', out),
    format: 'A4',
    preferCSSPageSize: true,
    printBackground: true,
  })
  console.info(`ok ${out}`)
}
await browser.close()
