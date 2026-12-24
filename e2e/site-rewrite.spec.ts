import { randomBytes } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { siteMapsDir } from '../packages/shared/src/config'
import { PASSWORD } from './helpers'

// Bukti bahwa alamat berawalan site (`/<site>/...`) yang diteruskan proxy tidak merusak SSE, upload besar, dan
// usePathname. Butuh worker + simulator site ini jalan (SSE) dan server di laptop yang sama (isi folder peta).

const E2E_SITE = process.env.FMS_SITE || 'bka'
const PART_SIZE = 8 * 1024 * 1024

test.beforeEach(async ({ page }) => {
  const res = await page.request.post('/api/auth/login', {
    data: { username: 'dispatcher', password: PASSWORD },
  })
  expect(res.status()).toBe(200)
})

test('SSE lewat awalan site tidak ditahan', async ({ page }) => {
  await page.goto('/map/site-meta.json') // origin saja, tanpa koneksi SSE lain
  const got = await page.evaluate(async (url) => {
    const stop = new AbortController()
    const res = await fetch(url, { signal: stop.signal })
    const at: number[] = []
    setTimeout(() => stop.abort(), 6_000)
    const reader = res.body?.getReader()
    try {
      while (reader && !(await reader.read()).done) at.push(performance.now())
    } catch {
      // dihentikan sesudah 6 detik
    }
    return { status: res.status, chunks: at.length, span: (at.at(-1) ?? 0) - (at[0] ?? 0) }
  }, `/${E2E_SITE}/api/stream`)
  expect(got.status).toBe(200)
  expect(got.chunks).toBeGreaterThanOrEqual(3)
  expect(got.span).toBeGreaterThan(2_000)
})

test('potongan 8 MiB sampai utuh', async ({ page }) => {
  const api = `/${E2E_SITE}/api/site/basemaps`
  const made = await page.request.post(api, {
    data: { name: 'E2E rewrite', fileName: 'x.pdf', bytes: PART_SIZE },
  })
  expect(made.status()).toBe(201)
  const { id } = (await made.json()).data as { id: string }
  try {
    const body = Buffer.concat([Buffer.from('%PDF-1.7'), randomBytes(PART_SIZE - 8)])
    const put = await page.request.put(`${api}/${id}/parts/1`, {
      data: body,
      headers: { 'content-type': 'application/octet-stream' },
    })
    expect(put.status()).toBe(200)
    const part = `${siteMapsDir(E2E_SITE)}/uploads/${id}/part-1`
    expect(statSync(part).size).toBe(PART_SIZE)
    expect(readFileSync(part).equals(body)).toBe(true)
  } finally {
    await page.request.delete(`${api}/${id}`)
  }
})

test('DXF desain 15 MB tidak terpotong', async ({ page }) => {
  const dxf = readFileSync(resolve(import.meta.dirname, 'fixtures/maps/design-sample.dxf'), 'latin1')
  const comment = `999\n${'x'.repeat(250)}\n`
  const big = comment.repeat(Math.ceil((15 * 1024 * 1024) / comment.length)) + dxf
  const res = await page.request.post(`/${E2E_SITE}/api/site/overlays/preview`, {
    multipart: {
      epsg: '32750',
      file: { name: 'besar.dxf', mimeType: 'application/dxf', buffer: Buffer.from(big, 'latin1') },
    },
  })
  expect(res.status()).toBe(200)
})

test('usePathname sama di server dan browser', async ({ page }) => {
  const errors: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`/${E2E_SITE}/live`)
  // menu aktif di rail dihitung dari usePathname
  await expect(page.locator('nav a[aria-current="page"]').first()).toHaveAttribute(
    'href',
    `/${E2E_SITE}/live`,
  )
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible({ timeout: 60_000 })
  expect(page.url()).toContain(`/${E2E_SITE}/live`)
  expect(errors.filter((e) => /hydrat/i.test(e))).toEqual([])
})

test('proxy tidak jalan dua kali', async ({ page }) => {
  expect((await page.request.get(`/${E2E_SITE}/${E2E_SITE}/live`)).status()).toBe(404)
})
