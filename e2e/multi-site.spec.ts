import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test'
import { listApiRoutes } from '../apps/web/src/server/testing/api-routes'
import { createDb } from '../packages/db/src/client'
import { coreDbUrl } from '../packages/db/src/site-db'
import { BASE_URL, pickOption, s } from './helpers'
import { pairAndLogin, submitP2h, waitTabletMain } from './tablet-helpers'

// Pemisahan site lewat browser dan HTTP. Butuh site mbma dan wbn, masing-masing dengan worker + simulator jalan.
// Akun e2e-mbma (cuma MBMA) dan e2e-owner (MBMA dan WBN) dibuat langsung di core, dihapus di akhir.

const bcrypt = createRequire(new URL('../packages/db/package.json', import.meta.url))('bcryptjs') as {
  hash(plain: string, rounds: number): Promise<string>
}
const SECRET = randomBytes(18).toString('base64url')
const MBMA_USER = 'e2e-mbma'
const OWNER = 'e2e-owner'
const SHOTS = 'output/e2e/multi-site'
const TABLET_ROUTE = /^\/api\/tablet\//
/** Layar masuk tablet belum punya identitas, sama dengan TABLET_BEFORE_LOGIN di `site-guard.test.ts`. */
const TABLET_BEFORE_LOGIN = [
  '/api/tablet/login',
  '/api/tablet/logout',
  '/api/tablet/operators/[id]/photo',
  '/api/tablet/roster',
  '/api/tablet/units',
]

const core = createDb(coreDbUrl(), { max: 1, applicationName: 'e2e-multi-site' })

async function removeAccounts() {
  await core`DELETE FROM core.account_site WHERE account_id IN ${core([MBMA_USER, OWNER])}`
  await core`DELETE FROM core.account WHERE id IN ${core([MBMA_USER, OWNER])}`
}

test.beforeAll(async () => {
  await removeAccounts()
  const hash = await bcrypt.hash(SECRET, 10)
  for (const [id, sites] of [
    [MBMA_USER, ['mbma']],
    [OWNER, ['mbma', 'wbn']],
  ] as const) {
    await core`INSERT INTO core.account (id, full_name, password_hash) VALUES (${id}, ${id}, ${hash})`
    for (const site of sites)
      await core`INSERT INTO core.account_site (account_id, site_id, role_id) VALUES (${id}, ${site}, 'admin')`
  }
})

test.afterAll(async () => {
  try {
    await removeAccounts()
  } finally {
    await core.end({ timeout: 5 })
  }
})

async function signedIn(browser: Browser, username: string): Promise<BrowserContext> {
  const ctx = await browser.newContext({ baseURL: BASE_URL })
  const res = await ctx.request.post('/api/auth/login', { data: { username, password: SECRET } })
  expect(res.status()).toBe(200)
  return ctx
}

async function fillLogin(page: Page, username: string) {
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill(SECRET)
  await page.getByRole('button', { name: 'Masuk', exact: true }).click()
}

const switcher = (page: Page) => page.getByRole('combobox', { name: 'Pilih site' })

async function unitIds(ctx: BrowserContext, site: string): Promise<string[]> {
  const res = await ctx.request.get(s('/api/units', site))
  expect(res.status()).toBe(200)
  return ((await res.json()).data as { id: string }[]).map((u) => u.id)
}

/** Id unit yang digambar di Site Monitor, isinya dari stream. */
const mapUnits = (page: Page) =>
  page.evaluate(() => {
    type Source = { serialize(): { data?: { features?: { properties?: { id?: string } }[] } } }
    const map = (window as unknown as { __fmsMap?: { getSource(id: string): Source | undefined } }).__fmsMap
    return (map?.getSource('units')?.serialize().data?.features ?? []).map((f) => f.properties?.id ?? '')
  })

async function showsOnly(page: Page, own: string[]) {
  await expect.poll(async () => (await mapUnits(page)).length, { timeout: 60_000 }).toBeGreaterThan(0)
  expect((await mapUnits(page)).filter((id) => !own.includes(id))).toEqual([])
}

/** Unit kedua site, dipastikan tidak ada yang sama: kalau sama, tes di bawah tidak membuktikan apa pun. */
async function bothUnits(ctx: BrowserContext) {
  const mbma = await unitIds(ctx, 'mbma')
  const wbn = await unitIds(ctx, 'wbn')
  expect(mbma.length).toBeGreaterThan(0)
  expect(wbn.length).toBeGreaterThan(0)
  expect(mbma.filter((id) => wbn.includes(id))).toEqual([])
  return { mbma, wbn }
}

test('user MBMA di alamat WBN: semua route API ditolak', async ({ browser }) => {
  const ctx = await signedIn(browser, MBMA_USER)
  expect((await ctx.request.get(s('/api/units', 'mbma'))).status()).toBe(200)
  const routes = listApiRoutes().filter((r) => !TABLET_BEFORE_LOGIN.includes(r.path))
  expect(routes.length).toBeGreaterThan(120)
  const wrong: string[] = []
  for (const r of routes)
    for (const method of r.methods) {
      const path = s(r.path.replace(/\[\w+\]/g, '1'), 'wbn')
      const status = (await ctx.request.fetch(path, { method, maxRedirects: 0 })).status()
      const want = TABLET_ROUTE.test(r.path) ? 401 : 404
      if (status !== want) wrong.push(`${method} ${path}: ${status}, harusnya ${want}`)
    }
  expect(wrong).toEqual([])
  await ctx.close()
})

test('halaman /wbn/live dan /xyz/live untuk user MBMA sama-sama 404', async ({ browser }) => {
  const ctx = await signedIn(browser, MBMA_USER)
  const page = await ctx.newPage()
  for (const site of ['wbn', 'xyz']) {
    const res = await page.goto(`/${site}/live`)
    expect(res?.status(), site).toBe(404)
    await expect(page.getByRole('heading', { name: 'Halaman tidak ditemukan' })).toBeVisible()
  }
  await ctx.close()
})

test('owner pindah site lewat pemilih: alamat, nama site, dan unit berganti', async ({ browser }) => {
  const ctx = await signedIn(browser, OWNER)
  const page = await ctx.newPage()
  const { mbma, wbn } = await bothUnits(ctx)

  await page.goto('/mbma/live')
  await expect(switcher(page)).toContainText('MBMA')
  await showsOnly(page, mbma)
  await pickOption(switcher(page), /WBN/)
  await expect(page).toHaveURL(/\/wbn\/live$/)
  await expect(switcher(page)).toContainText('WBN')
  await showsOnly(page, wbn)
  await ctx.close()
})

test('router ke site lain tanpa muat ulang: halaman dimuat ulang penuh', async ({ browser }) => {
  const ctx = await signedIn(browser, OWNER)
  const page = await ctx.newPage()
  await page.goto('/mbma/alerts')
  await expect(switcher(page)).toContainText('MBMA')
  type W = Window & { __mark?: boolean; next: { router: { push(href: string): void } } }
  const marked = () => page.evaluate(() => (window as unknown as W).__mark === true)
  const push = (href: string) =>
    page.evaluate((h) => {
      const w = window as unknown as W
      w.__mark = true
      w.next.router.push(h)
    }, href)

  // pembanding: di site yang sama router memang tidak memuat ulang
  // dorongan sebelum React siap hilang begitu saja, jadi diulang
  await expect(async () => {
    await push('/mbma/units')
    await expect(page).toHaveURL(/\/mbma\/units$/, { timeout: 2_000 })
  }).toPass({ timeout: 30_000 })
  await expect(page.getByRole('heading', { name: 'Unit', exact: true, level: 1 })).toBeVisible()
  expect(await marked()).toBe(true)

  await push('/wbn/alerts')
  await expect(page).toHaveURL(/\/wbn\/alerts$/)
  await expect.poll(() => marked().catch(() => true), { timeout: 20_000 }).toBe(false)
  await expect(switcher(page)).toContainText('WBN')
  await ctx.close()
})

test('aturan alert belum disimpan: pindah site dan pindah menu ditanyakan dulu', async ({ browser }) => {
  const ctx = await signedIn(browser, OWNER)
  const mbmaUnit = (await unitIds(ctx, 'mbma'))[0] ?? ''
  const page = await ctx.newPage()
  await page.goto('/mbma/settings')
  const field = page.getByLabel('Durasi minimum')
  const before = await field.inputValue()
  await field.fill(String(Number(before) + 1))

  const asked: string[] = []
  page.once('dialog', (d) => {
    asked.push(d.type())
    void d.dismiss()
  })
  await pickOption(switcher(page), /WBN/)
  await expect.poll(() => asked).toEqual(['beforeunload'])
  await expect(page).toHaveURL(/\/mbma\/settings$/)
  await expect(field).toHaveValue(String(Number(before) + 1))

  await page.getByRole('navigation', { name: 'Menu utama' }).locator('a[href="/mbma/alerts"]').click()
  const ask = page.getByRole('dialog')
  await expect(ask).toContainText('1 perubahan belum disimpan akan hilang.')
  await ask.getByRole('button', { name: 'Tetap di sini' }).click()
  await expect(page).toHaveURL(/\/mbma\/settings$/)
  await page.getByRole('navigation', { name: 'Menu utama' }).locator('a[href="/mbma/alerts"]').click()
  await ask.getByRole('button', { name: 'Buang perubahan' }).click()
  await expect(page).toHaveURL(/\/mbma\/alerts$/)

  // jalan keluar lain: Cari cepat, ganti bahasa, Keluar
  await page.goto('/mbma/settings')
  const dirty = async () => {
    await expect(field).toHaveValue(before)
    await field.fill(String(Number(before) + 1))
  }
  await dirty()
  await page.keyboard.press('ControlOrMeta+k')
  await page.getByRole('combobox', { name: 'Cari cepat' }).fill(mbmaUnit)
  await expect(page.getByRole('option').first()).toContainText(mbmaUnit, { timeout: 15_000 })
  await page.getByRole('combobox', { name: 'Cari cepat' }).press('Enter')
  await ask.getByRole('button', { name: 'Tetap di sini' }).click()
  await expect(page).toHaveURL(/\/mbma\/settings$/)

  const lang = async () => (await ctx.cookies()).find((c) => c.name === 'fms_lang')?.value ?? 'id'
  await page.getByRole('button', { name: 'EN', exact: true }).click()
  await expect(ask).toContainText('1 perubahan belum disimpan akan hilang.')
  expect(await lang()).toBe('id')
  await ask.getByRole('button', { name: 'Tetap di sini' }).click()

  const menu = page.locator('[data-slot="dropdown-menu-content"]')
  const allSites = async () => {
    await page.getByRole('button', { name: new RegExp(OWNER) }).click()
    await page.getByRole('menuitem', { name: 'Semua site' }).click()
    await expect(ask).toContainText('1 perubahan belum disimpan akan hilang.')
    await expect(menu).toHaveCount(0)
  }
  await allSites()
  await ask.getByRole('button', { name: 'Tetap di sini' }).click()
  await expect(page).toHaveURL(/\/mbma\/settings$/)
  await allSites()
  // tanda di window hilang = halaman dimuat ulang penuh, bukan pindah lewat router
  await page.evaluate(() => {
    ;(window as unknown as { __mark?: boolean }).__mark = true
  })
  await ask.getByRole('button', { name: 'Buang perubahan' }).click()
  await expect(page).toHaveURL(/\/sites$/)
  expect(await page.evaluate(() => (window as unknown as { __mark?: boolean }).__mark ?? false)).toBe(false)
  await page.goto('/mbma/settings')
  await dirty()

  const logout = async () => {
    await page.getByRole('button', { name: new RegExp(OWNER) }).click()
    await page.getByRole('menuitem', { name: 'Keluar' }).click()
  }
  await logout()
  await ask.getByRole('button', { name: 'Tetap di sini' }).click()
  // sesi masih ada, jadi isian masih bisa disimpan
  expect((await ctx.request.get('/mbma/api/units')).status()).toBe(200)
  await logout()
  await ask.getByRole('button', { name: 'Buang perubahan' }).click()
  await expect(page).toHaveURL(/\/login$/)
  expect((await ctx.request.get('/mbma/api/units')).status()).toBe(401)
  await ctx.close()
})

test('dua tab beda site: tiap tab cuma meminta data site-nya', async ({ browser }) => {
  const ctx = await signedIn(browser, OWNER)
  const units = await bothUnits(ctx)
  const open = async (site: 'mbma' | 'wbn') => {
    const page = await ctx.newPage()
    const seen: string[] = []
    page.on('request', (r) => {
      const { pathname } = new URL(r.url())
      if (/^\/\w+\/api\//.test(pathname)) seen.push(pathname)
    })
    await page.goto(`/${site}/live`)
    await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible({ timeout: 60_000 })
    return { page, site, seen }
  }
  const tabs = [await open('mbma'), await open('wbn')]
  await new Promise((r) => setTimeout(r, 10_000))
  for (const { page, site, seen } of tabs) {
    await showsOnly(page, units[site])
    expect(seen).toContain(`/${site}/api/stream`)
    expect(seen.filter((p) => !p.startsWith(`/${site}/`))).toEqual([])
  }
  await ctx.close()
})

test('akses dicabut saat tab terbuka: request berikutnya 404', async ({ browser }) => {
  const ctx = await signedIn(browser, MBMA_USER)
  const page = await ctx.newPage()
  await page.goto('/mbma/alerts')
  const units = () => page.evaluate(async () => (await fetch('/mbma/api/units')).status)
  expect(await units()).toBe(200)
  const grant = (on: boolean) =>
    core`UPDATE core.account_site SET is_active = ${on} WHERE account_id = ${MBMA_USER} AND site_id = 'mbma'`
  await grant(false)
  try {
    expect(await units()).toBe(404)
    // tab baru: tab lama sudah pindah sendiri begitu aksesnya dicabut, goto di situ bisa terpotong
    expect((await (await ctx.newPage()).goto('/mbma/alerts'))?.status()).toBe(404)
  } finally {
    await grant(true)
  }
  expect((await (await ctx.newPage()).goto('/mbma/alerts'))?.status()).toBe(200)
  await ctx.close()
})

test('/live membuka site terakhir, dan next kembali ke halaman yang diminta', async ({ browser }) => {
  const ctx = await signedIn(browser, OWNER)
  const page = await ctx.newPage()
  await page.goto('/wbn/live')
  await page.goto('/live')
  await expect(page).toHaveURL(/\/wbn\/live$/)
  expect((await ctx.request.post('/api/auth/logout')).ok()).toBe(true)
  await page.goto('/mbma/alerts')
  await expect(page).toHaveURL(/\/login\?next=%2Fmbma%2Falerts$/)
  await fillLogin(page, OWNER)
  await expect(page).toHaveURL(/\/mbma\/alerts$/)
  await ctx.close()
})

test('/login?next=/\\evil.com: tetap di origin sendiri', async ({ browser }) => {
  for (const next of ['/\\evil.com', '//evil.com', 'https://evil.com', '/mbma/\\evil.com']) {
    const ctx = await browser.newContext({ baseURL: BASE_URL })
    const page = await ctx.newPage()
    const outside: string[] = []
    page.on('request', (r) => {
      if (/evil\.com/.test(new URL(r.url()).host)) outside.push(r.url())
    })
    await page.goto(`/login?next=${encodeURIComponent(next)}`)
    await fillLogin(page, OWNER)
    await expect(page).not.toHaveURL(/\/login/)
    expect(new URL(page.url()).origin, next).toBe(new URL(BASE_URL).origin)
    expect(outside, next).toEqual([])
    await ctx.close()
  }
})

test('tablet MBMA: P2H, bugar selamat, layar utama; cookie-nya ditolak di WBN', async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: BASE_URL, viewport: { width: 1280, height: 800 } })
  const page = await ctx.newPage()
  const units = (await (await ctx.request.get('/mbma/api/tablet/units')).json()).data as { id: string }[]
  let unit = ''
  for (const u of units) {
    const res = await ctx.request.get(`/mbma/api/tablet/roster?unit=${encodeURIComponent(u.id)}`)
    const ops = (await res.json()).data?.operators as { isRoster: boolean }[] | undefined
    if (ops?.some((o) => o.isRoster)) {
      unit = u.id
      break
    }
  }
  expect(unit, 'unit MBMA dengan operator').not.toBe('')
  try {
    await pairAndLogin(page, unit, 'id', 'mbma')
    await expect(page.getByRole('button', { name: 'Semua aman' })).toBeVisible({ timeout: 30_000 })
    await page.screenshot({ path: `${SHOTS}/tablet-p2h.png` })
    await submitP2h(page, 'id', 'mbma')
    await waitTabletMain(page, 'Shift selesai')
    await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible({ timeout: 60_000 })
    await page.waitForTimeout(3_000)
    await page.screenshot({ path: `${SHOTS}/tablet-main.png` })

    expect((await ctx.request.get('/mbma/api/tablet/state')).status()).toBe(200)
    for (const [path, status] of [
      ['/api/tablet/state', 401],
      ['/api/tablet/stream', 401],
      ['/api/map/tiles/1/1/0/0', 404],
      ['/api/map/site/site-meta.json', 404],
    ] as const)
      expect((await ctx.request.get(s(path, 'wbn'))).status(), path).toBe(status)
    expect((await ctx.request.get('/mbma/api/map/site/site-meta.json')).status()).toBe(200)
  } finally {
    await ctx.request.post('/mbma/api/tablet/logout')
    await ctx.close()
  }
})
