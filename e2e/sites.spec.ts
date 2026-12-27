import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { expect as baseExpect, type Page, test } from '@playwright/test'
import { createDb } from '../packages/db/src/client'
import { coreDbUrl } from '../packages/db/src/site-db'
import { BASE_URL, E2E_SITE, login, pickOption, s } from './helpers'

// server dev mengompilasi halaman saat pertama dibuka: bisa lewat 5 detik bawaan
const expect = baseExpect.configure({ timeout: 60_000 })

// Halaman Semua site. Semua akun dibuat sendiri dengan password acak dan dihapus di akhir.
const bcrypt = createRequire(new URL('../packages/db/package.json', import.meta.url))('bcryptjs') as {
  hash(plain: string, rounds: number): Promise<string>
}
const SECRET = randomBytes(18).toString('base64url')
const TWO = 'e2e-s-dua'
const ONE = 'e2e-s-satu'
const NONE = 'e2e-s-tanpa'
const CENTRAL = 'e2e-s-pusat'
const ALL = [TWO, ONE, NONE, CENTRAL]

const core = createDb(coreDbUrl(), { max: 1, applicationName: 'e2e-sites' })
let sites: { id: string; name: string }[] = []

async function removeAccounts() {
  await core`DELETE FROM core.account_site WHERE account_id IN ${core(ALL)}`
  await core`DELETE FROM core.account WHERE id IN ${core(ALL)}`
}

test.beforeAll(async () => {
  await removeAccounts()
  sites = await core<{ id: string; name: string }[]>`
    SELECT id, name FROM core.site WHERE is_active ORDER BY id <> ${E2E_SITE}, sort`
  const hash = await bcrypt.hash(SECRET, 10)
  for (const id of ALL)
    await core`INSERT INTO core.account (id, full_name, password_hash, global_role)
      VALUES (${id}, ${id}, ${hash}, ${id === CENTRAL ? 'central_admin' : null})`
  for (const [id, count] of [
    [ONE, 1],
    [TWO, 2],
  ] as const)
    for (const site of sites.slice(0, count))
      await core`INSERT INTO core.account_site (account_id, site_id, role_id) VALUES (${id}, ${site.id}, 'owner')`
})

test.afterAll(async () => {
  try {
    await removeAccounts()
  } finally {
    await core.end({ timeout: 5 })
  }
})

const cards = (page: Page) => page.getByRole('main').getByRole('listitem')

test('owner dua site: login mendarat di Semua site, dua kartu, Buka site masuk ke site itu', async ({
  page,
}) => {
  test.skip(sites.length < 2, 'Butuh dua site aktif: jalankan `make site-add SITE=wbn` dulu')
  await login(page, TWO, SECRET)
  await expect(page).toHaveURL(/\/sites$/)
  await expect(cards(page)).toHaveCount(2)
  const other = sites[1] as { id: string; name: string }
  // urutan kartu ikut core.site.sort, tidak selalu E2E_SITE duluan
  expect((await cards(page).getByRole('heading').allTextContents()).sort()).toEqual(
    [sites[0]?.name ?? '', other.name].sort(),
  )
  // status selalu teks, apa pun keadaan worker saat ini
  for (const site of sites.slice(0, 2))
    await expect(
      page.getByRole('listitem', { name: site.name }).getByText(/^(Online|Offline)$/),
    ).toBeVisible()

  await expect(page.getByRole('img', { name: `Peta ${other.name}` })).toBeVisible()
  const search = page.getByRole('searchbox', { name: 'Cari site' })
  await search.fill('zzz')
  await expect(page.getByText('Tidak ada site yang cocok')).toBeVisible()
  await search.fill(other.name.toLowerCase())
  await expect(cards(page)).toHaveCount(1)

  // perpindahan dibatalkan dulu: halaman lama tetap ada, jadi layar memuatnya bisa dicek. Navigasi yang ditahan membuat
  // Playwright menunggu navigasi itu, bukan membaca layarnya
  const stay = `**/{${sites[0]?.id},${other.id}}/overview`
  const open = page.getByRole('link', { name: `Buka site ${other.name}` })
  await page.route(stay, (route) => route.abort('aborted'))
  await open.click()
  await expect(page.getByText(`Membuka ${other.name}`)).toBeVisible()
  await page.unroute(stay)
  await page.reload()
  await open.click()
  await expect(page).toHaveURL(new RegExp(`/${other.id}/overview$`))

  const back = sites[0] as { id: string; name: string }
  const picker = page.getByRole('combobox', { name: 'Pilih site' })
  await expect(picker).toBeVisible()
  await page.route(stay, (route) => route.abort('aborted'))
  await pickOption(picker, back.name)
  await expect(page.getByText(`Pindah ke ${back.name}`)).toBeVisible()
  await page.unroute(stay)
  await page.reload()
  await pickOption(picker, back.name)
  await expect(page).toHaveURL(new RegExp(`/${back.id}/overview$`))
  await pickOption(page.getByRole('combobox', { name: 'Pilih site' }), 'Semua site')
  await expect(page).toHaveURL(/\/sites$/)
  await expect(cards(page)).toHaveCount(2)
  // site terakhir tidak mengubah halaman awal
  await page.goto('/')
  await expect(page).toHaveURL(/\/sites$/)
})

test('satu site: login langsung ke site-nya, /api/sites cuma memuat site itu', async ({ page }) => {
  await login(page, ONE, SECRET)
  await expect(page).toHaveURL(new RegExp(`${s('/overview')}$`))
  const { data } = await (await page.request.get('/api/sites')).json()
  expect(data.sites.map((x: { id: string }) => x.id)).toEqual([E2E_SITE])
})

test('Admin pusat: Semua site berisi semua site aktif', async ({ page }) => {
  await login(page, CENTRAL, SECRET)
  await expect(page).toHaveURL(/\/sites$/)
  await expect(cards(page)).toHaveCount(sites.length)
})

test('tanpa site: keterangan, bukan login berulang', async ({ page }) => {
  await login(page, NONE, SECRET)
  await expect(page).toHaveURL(/\/sites$/)
  await expect(page.getByText('Akun ini belum punya akses ke site mana pun.')).toBeVisible()
  for (const path of ['/', '/login', '/live']) {
    await page.goto(path)
    await expect(page, path).toHaveURL(/\/sites$/)
  }
})

test('server gagal: keterangan dan Coba lagi. Tab tersembunyi tidak memuat ulang', async ({ page }) => {
  let broken = true
  let waiting = 0
  let hold: Promise<void> | null = null
  await page.route('**/api/sites', async (route) => {
    if (!broken) return route.continue()
    waiting += 1
    await hold
    await route.fulfill({
      status: 500,
      json: { error: { code: 'INTERNAL', message: 'Server sedang bermasalah.' } },
    })
  })
  await login(page, ONE, SECRET)
  await page.goto('/sites')
  await expect(page.getByRole('status', { name: 'Memuat data' })).toBeVisible()
  await expect(page.getByText('Daftar site belum bisa dimuat')).toBeVisible({ timeout: 20_000 })
  await expect(cards(page)).toHaveCount(0)
  // muat ulang berikutnya sedang jalan: layar galat tetap, tidak kembali ke kerangka
  let answer = () => {}
  hold = new Promise<void>((go) => {
    answer = go
  })
  waiting = 0
  await expect.poll(() => waiting, { timeout: 25_000 }).toBeGreaterThan(0)
  await expect(page.getByText('Server sedang bermasalah.')).toBeVisible()
  await expect(page.getByRole('status', { name: 'Memuat data' })).toHaveCount(0)
  broken = false
  answer()
  await page.getByRole('button', { name: 'Coba lagi' }).click()
  await expect(cards(page)).toHaveCount(1)

  let calls = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/api/sites')) calls += 1
  })
  await expect.poll(() => calls, { timeout: 25_000 }).toBeGreaterThan(0)
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    window.dispatchEvent(new Event('visibilitychange'))
  })
  const before = calls
  await page.waitForTimeout(20_000)
  expect(calls).toBe(before)
})

test('offline: kartu lama diganti keterangan galat, kembali sendiri saat tersambung', async ({ page }) => {
  await login(page, CENTRAL, SECRET)
  await expect(cards(page)).toHaveCount(sites.length)
  await page.context().setOffline(true)
  await expect(page.getByText('Daftar site belum bisa dimuat')).toBeVisible()
  await expect(page.getByText('Koneksi ke server putus. Cek jaringan lalu coba lagi.')).toBeVisible()
  await expect(cards(page)).toHaveCount(0)
  await page.context().setOffline(false)
  await expect(cards(page)).toHaveCount(sites.length)
})

test('telemetri jalan tapi angka shift belum ada: tidak menyalahkan alat', async ({ page }) => {
  const none = { units: null, production: [], openAlerts: null, href: null, state: 'empty' }
  await page.route('**/api/sites', (route) =>
    route.fulfill({
      json: {
        data: {
          sites: [
            { ...none, id: 'a', name: 'Site A', ageS: 4 },
            { ...none, id: 'b', name: 'Site B', ageS: null },
          ],
        },
      },
    }),
  )
  await login(page, CENTRAL, SECRET)
  await page.goto('/sites')
  await expect(page.getByRole('listitem', { name: 'Site A' })).toContainText('Angka shift belum tersedia.')
  await expect(page.getByRole('listitem', { name: 'Site B' })).toContainText(
    'Angka muncul begitu alat di site ini mengirim data.',
  )
})

test('akun dinonaktifkan saat tab terbuka: pindah ke /login', async ({ browser }) => {
  const page = await browser.newPage({ baseURL: BASE_URL })
  await login(page, CENTRAL, SECRET)
  await expect(cards(page)).toHaveCount(sites.length)
  await core`UPDATE core.account SET is_active = false WHERE id = ${CENTRAL}`
  await expect(page).toHaveURL(/\/login/)
  await page.close()
})

test('bahasa Inggris: tidak ada teks Indonesia di luar nama site', async ({ page }) => {
  await login(page, TWO, SECRET)
  await page.context().addCookies([{ name: 'fms_lang', value: 'en', url: BASE_URL }])
  await page.goto('/sites')
  await expect(page.getByRole('heading', { name: 'All sites', level: 1 })).toBeVisible()
  await expect(cards(page).getByRole('link', { name: /^Open site/ })).toHaveCount(Math.min(2, sites.length))
  await expect(page.getByRole('main')).not.toContainText(
    /Semua|Buka|Kondisi|lalu|Belum|Data ter|Produksi|terbuka|Angka/,
  )
})
