import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test'
import { BASE_URL, DEVELOPER_PASSWORD, INDONESIAN, login, s } from './helpers'

// Role developer + menu Hak akses (docs/superpowers/specs/2026-11-07-hak-akses-developer-design.md; admin ikut sejak 14 Nov).
const SHOTS = 'output/screenshots'

type Role = { id: string; fullAccess: boolean; homeKey: string; keys: string[] }
type AccessData = { roles: Role[]; version: number }

async function newContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ baseURL: BASE_URL, viewport: { width: 1280, height: 800 } })
}

async function getAccess(page: Page): Promise<AccessData> {
  const res = await page.request.get(s('/api/access'))
  expect(res.status()).toBe(200)
  return (await res.json()).data as AccessData
}

test.describe('tanpa akun developer', () => {
  test('Masuk cepat tanpa developer', async ({ page }) => {
    await page.goto('/login')
    const quick = page.locator('section[aria-labelledby="quick-login"]')
    if ((await quick.count()) > 0) await expect(quick).not.toContainText('developer')
  })

  test('safety tidak bisa membuka Hak akses, PUT ditolak', async ({ page }) => {
    await login(page, 'safety')
    await page.goto('/access')
    await expect(page).not.toHaveURL(/\/access/)
    await expect(page.getByText('Akun ini tidak punya akses ke Hak akses')).toBeVisible()
    const res = await page.request.put(s('/api/access'), { data: { version: 0, roles: [] } })
    expect(res.status()).toBe(403)
  })

  // Abel 14 Nov: admin boleh membuka Hak akses dan Jam shift. Role berlaku di semua site, jadi admin cuma melihat
  test('admin bisa membuka Hak akses (cuma lihat) dan Jam shift', async ({ page }) => {
    await login(page, 'admin')
    await page.goto('/access')
    await expect(page).toHaveURL(/\/access/)
    const cell = page.getByRole('checkbox', { name: 'Fuel untuk Safety' })
    await expect(cell).toBeVisible({ timeout: 60_000 })
    await expect(cell).toBeDisabled()
    expect((await page.request.get(s('/api/access'))).status()).toBe(200)
    const res = await page.request.put(s('/api/access'), { data: { version: 0, roles: [] } })
    expect(res.status()).toBe(403)
    expect((await page.request.get(s('/api/shifts'))).status()).toBe(200)
  })
})

test.describe
  .serial('developer', () => {
    test.skip(
      !DEVELOPER_PASSWORD,
      'Isi DEVELOPER_PASSWORD di .env lalu jalankan make seed atau make user-add supaya akun developer ada',
    )

    let original: AccessData

    test.beforeAll(async ({ browser }) => {
      const ctx = await newContext(browser)
      const page = await ctx.newPage()
      await login(page, 'developer', DEVELOPER_PASSWORD)
      original = await getAccess(page)
      await ctx.close()
    })

    test.afterAll(async ({ browser }) => {
      const ctx = await newContext(browser)
      const page = await ctx.newPage()
      await login(page, 'developer', DEVELOPER_PASSWORD)
      const now = await getAccess(page)
      const roles = original.roles
        .filter((r) => !r.fullAccess)
        .filter((r) => {
          const cur = now.roles.find((x) => x.id === r.id)
          return (
            !cur || cur.homeKey !== r.homeKey || [...cur.keys].sort().join() !== [...r.keys].sort().join()
          )
        })
        .map((r) => ({ id: r.id, keys: r.keys, homeKey: r.homeKey }))
      if (roles.length > 0) {
        const res = await page.request.put(s('/api/access'), { data: { version: now.version, roles } })
        expect(res.status()).toBe(200)
      }
      await ctx.close()
    })

    async function devPage(browser: Browser): Promise<{ ctx: BrowserContext; page: Page }> {
      const ctx = await newContext(browser)
      const page = await ctx.newPage()
      await login(page, 'developer', DEVELOPER_PASSWORD)
      await page.goto('/access')
      await expect(page.getByRole('checkbox', { name: 'Fuel untuk Safety' })).toBeVisible({ timeout: 60_000 })
      return { ctx, page }
    }

    test('beri lalu cabut Fuel untuk Safety, berlaku tanpa muat ulang', async ({ browser }) => {
      const sctx = await newContext(browser)
      const safety = await sctx.newPage()
      await login(safety, 'safety')
      await safety.goto('/fuel')
      await expect(safety).not.toHaveURL(/\/fuel/)
      await expect(safety.getByText('Akun ini tidak punya akses ke Fuel')).toBeVisible()
      await safety.goto('/live')
      await expect(safety.locator(`nav a[href="${s('/fuel')}"]`)).toHaveCount(0)

      const { ctx, page } = await devPage(browser)
      await page.screenshot({ path: `${SHOTS}/e2e-access-1280.png` })
      const cell = page.getByRole('checkbox', { name: 'Fuel untuk Safety' })
      await cell.scrollIntoViewIfNeeded()
      const box = await cell.boundingBox()
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(32)
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(32)
      await cell.click()
      await expect(page.getByText('1 perubahan belum disimpan')).toBeVisible()
      await page.getByRole('button', { name: 'Simpan', exact: true }).click()
      const dialog = page.getByRole('dialog', { name: 'Simpan perubahan hak akses?' })
      await expect(dialog).toContainText('Safety: tambah Fuel')
      await page.screenshot({ path: `${SHOTS}/e2e-access-save-dialog.png` })
      await dialog.getByRole('button', { name: 'Simpan perubahan' }).click()
      await expect(page.getByText('Hak akses disimpan dan langsung berlaku')).toBeVisible()

      // safety: menu Fuel muncul tanpa muat ulang
      await expect(safety.locator(`nav a[href="${s('/fuel')}"]`)).toHaveCount(1, { timeout: 15_000 })
      await expect(safety.getByText('Hak akses kamu diperbarui')).toBeVisible()
      await safety.screenshot({ path: `${SHOTS}/e2e-access-safety-granted.png` })
      await safety.locator(`nav a[href="${s('/fuel')}"]`).click()
      await expect(safety).toHaveURL(/\/fuel/)
      expect((await safety.request.get(s('/api/reports/fuel'))).status()).toBe(200)

      // cabut lagi saat safety sedang di /fuel
      await page.getByRole('checkbox', { name: 'Fuel untuk Safety' }).click()
      await page.getByRole('button', { name: 'Simpan', exact: true }).click()
      await expect(page.getByRole('dialog')).toContainText('Safety: hapus Fuel')
      await page.getByRole('button', { name: 'Simpan perubahan' }).click()
      await expect(page.getByText('Hak akses disimpan dan langsung berlaku').first()).toBeVisible()
      await expect(safety).not.toHaveURL(/\/fuel/, { timeout: 15_000 })
      await expect(safety.getByText('Akses ke Fuel sudah dicabut')).toBeVisible()
      await expect(safety.locator(`nav a[href="${s('/fuel')}"]`)).toHaveCount(0)
      await safety.screenshot({ path: `${SHOTS}/e2e-access-safety-revoked.png` })
      await ctx.close()
      await sctx.close()
    })

    test('dua tab: simpan dari draft lama ditolak dengan pesan bentrok', async ({ browser }) => {
      const { ctx, page: tab1 } = await devPage(browser)
      const tab2 = await ctx.newPage()
      await tab2.goto('/access')
      const cell2 = tab2.getByRole('checkbox', { name: 'Kamera untuk Manajemen' })
      await cell2.click()
      await expect(tab2.getByText('1 perubahan belum disimpan')).toBeVisible()

      await tab1.getByRole('checkbox', { name: 'Kamera untuk Maintenance' }).click()
      await tab1.getByRole('button', { name: 'Simpan', exact: true }).click()
      await tab1.getByRole('button', { name: 'Simpan perubahan' }).click()
      await expect(tab1.getByText('Hak akses disimpan dan langsung berlaku')).toBeVisible()

      await tab2.bringToFront()
      await tab2.getByRole('button', { name: 'Simpan', exact: true }).click()
      await tab2.getByRole('button', { name: 'Simpan perubahan' }).click()
      const banner = tab2.getByRole('alert').filter({ hasText: 'Hak akses baru saja diubah' })
      await expect(banner).toContainText(
        'Hak akses baru saja diubah Developer. Muat ulang untuk melihat versi terbaru.',
      )
      await expect(tab2.locator('td[data-changed="true"]')).toHaveCount(1)
      await expect(tab2.getByRole('dialog')).toBeHidden()
      await tab2.waitForTimeout(300)
      await tab2.screenshot({ path: `${SHOTS}/e2e-access-conflict.png` })
      await banner.getByRole('button', { name: 'Muat ulang' }).click()
      await expect(tab2.getByText(/perubahan belum disimpan/)).toBeHidden()
      await expect(banner).toBeHidden()
      await ctx.close()
    })

    test('validasi dan penjaga pindah halaman', async ({ browser }) => {
      const { ctx, page } = await devPage(browser)
      const safety = original.roles.find((r) => r.id === 'safety')
      const labels: Record<string, string> = {
        live: 'Site Monitor',
        units: 'Unit',
        alerts: 'Fleet Update',
        attendance: 'Kehadiran',
        operators: 'Operator',
        cameras: 'Kamera',
        chat: 'Komunikasi',
        safety: 'Safety',
        playback: 'Playback',
        reports: 'Laporan',
      }
      for (const k of safety?.keys ?? []) {
        await page.getByRole('checkbox', { name: `${labels[k] ?? k} untuk Safety`, exact: true }).click()
      }
      await expect(page.getByText('Safety: pilih minimal satu menu.').first()).toBeVisible()
      await expect(page.getByRole('button', { name: 'Simpan', exact: true })).toBeDisabled()
      await page.screenshot({ path: `${SHOTS}/e2e-access-invalid.png` })
      await page.getByRole('button', { name: 'Batalkan' }).click()

      await page.getByRole('checkbox', { name: 'Site Monitor untuk Safety', exact: true }).click()
      await expect(page.getByText('otomatis', { exact: true })).toBeVisible()
      const rail = page.getByRole('navigation', { name: 'Menu utama' })
      await rail.locator(`a[href="${s('/live')}"]`).click()
      await expect(page.getByRole('dialog', { name: 'Buang perubahan?' })).toBeVisible()
      await page.screenshot({ path: `${SHOTS}/e2e-access-discard.png` })
      await page.getByRole('button', { name: 'Tetap di sini' }).click()
      await expect(page).toHaveURL(/\/access/)
      await rail.locator(`a[href="${s('/live')}"]`).click()
      await page.getByRole('button', { name: 'Buang perubahan' }).click()
      await expect(page).toHaveURL(/\/live/)
      await ctx.close()
    })

    test('1024 px: tabel bergulir di dalam wadah, kolom menu tetap terlihat', async ({ browser }) => {
      const { ctx, page } = await devPage(browser)
      await page.setViewportSize({ width: 1024, height: 768 })
      await page.waitForTimeout(500)
      const wrap = page.getByTestId('access-table')
      const m = await wrap.evaluate((el) => ({
        doc: document.documentElement.scrollWidth,
        inner: window.innerWidth,
        sw: el.scrollWidth,
        cw: el.clientWidth,
      }))
      expect(m.doc).toBeLessThanOrEqual(m.inner)
      expect(m.sw).toBeGreaterThan(m.cw)
      await page.screenshot({ path: `${SHOTS}/e2e-access-1024.png` })
      await wrap.evaluate((el) => {
        el.scrollLeft = el.scrollWidth
      })
      await page.waitForTimeout(300)
      const wrapBox = await wrap.boundingBox()
      const first = await wrap.locator('tbody th[scope="row"]').first().boundingBox()
      expect(first && wrapBox ? first.x >= wrapBox.x - 1 && first.x < wrapBox.x + wrapBox.width : false).toBe(
        true,
      )
      await page.screenshot({ path: `${SHOTS}/e2e-access-1024-scrolled.png` })
      await ctx.close()
    })

    test('bahasa Inggris tanpa sisa teks Indonesia', async ({ browser }) => {
      const ctx = await newContext(browser)
      await ctx.addCookies([{ name: 'fms_lang', value: 'en', url: BASE_URL }])
      const page = await ctx.newPage()
      await login(page, 'developer', DEVELOPER_PASSWORD)
      await page.goto('/access')
      await expect(page.getByRole('checkbox', { name: 'Fuel for Safety' })).toBeVisible({ timeout: 60_000 })
      const main = page.locator('main')
      // biome-ignore lint/performance/useDomNodeTextContent: butuh teks yang benar-benar tampil, per baris
      const lines = (await main.innerText()).split('\n').filter((l) => INDONESIAN.test(l))
      expect(lines).toEqual([])
      await page.screenshot({ path: `${SHOTS}/e2e-access-en.png` })
      await ctx.close()
    })

    test('riwayat memuat perubahan terakhir', async ({ browser }) => {
      const { ctx, page } = await devPage(browser)
      // buat perubahan sendiri (Kamera untuk Maintenance dibalik) supaya tes tidak bergantung tes sebelumnya;
      // afterAll mengembalikan hak akses ke keadaan awal
      const now = await getAccess(page)
      const m = now.roles.find((r) => r.id === 'maintenance')
      expect(m).toBeTruthy()
      const keys = m?.keys.includes('cameras')
        ? m.keys.filter((k) => k !== 'cameras')
        : [...(m?.keys ?? []), 'cameras']
      const put = await page.request.put(s('/api/access'), {
        data: { version: now.version, roles: [{ id: 'maintenance', keys, homeKey: m?.homeKey }] },
      })
      expect(put.status()).toBe(200)
      await page.reload()
      await page.getByRole('button', { name: 'Riwayat' }).click()
      const sheet = page.getByRole('dialog', { name: 'Riwayat hak akses' })
      const top = sheet.locator('ol > li').first()
      await expect(top).toContainText('oleh Developer')
      await expect(top).toContainText(/Maintenance: (tambah|hapus) Kamera/)
      await page.screenshot({ path: `${SHOTS}/e2e-access-history.png` })
      await ctx.close()
    })
  })
