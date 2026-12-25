import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test'
import { createDb } from '../packages/db/src/client'
import { coreDbUrl } from '../packages/db/src/site-db'
import { BASE_URL, E2E_SITE, login, pickOption, s } from './helpers'

// Halaman Pengguna. Semua akun dibuat sendiri dengan password acak dan dihapus di akhir; akun yang sudah ada cuma dibaca.
const bcrypt = createRequire(new URL('../packages/db/package.json', import.meta.url))('bcryptjs') as {
  hash(plain: string, rounds: number): Promise<string>
}
const SECRET = randomBytes(18).toString('base64url')
const ADMIN = 'e2e-u-admin'
const DEMO = 'e2e-u-demo'
const DISPATCHER = 'e2e-u-disp'
const TWO_SITES = 'e2e-u-dua'
const OFF = 'e2e-u-mati'
const NEW = 'e2e-u-baru'
const DEV = 'e2e-u-dev'
const ALL = [ADMIN, DEMO, DISPATCHER, TWO_SITES, OFF, NEW, DEV]

const core = createDb(coreDbUrl(), { max: 1, applicationName: 'e2e-users' })
let otherSite: { id: string; name: string } | undefined

async function removeAccounts() {
  await core`DELETE FROM core.account_site WHERE account_id IN ${core(ALL)}`
  await core`DELETE FROM core.account WHERE id IN ${core(ALL)}`
}

test.beforeAll(async () => {
  await removeAccounts()
  ;[otherSite] = await core<{ id: string; name: string }[]>`
    SELECT id, name FROM core.site WHERE is_active AND id <> ${E2E_SITE} ORDER BY sort LIMIT 1`
  const hash = await bcrypt.hash(SECRET, 10)
  for (const [id, role, isDemo] of [
    [ADMIN, 'admin', false],
    [DEMO, 'admin', true],
    [DISPATCHER, 'dispatcher', false],
    [TWO_SITES, 'manager', false],
    [OFF, 'admin', false],
  ] as const) {
    await core`INSERT INTO core.account (id, full_name, password_hash, is_demo) VALUES (${id}, ${id}, ${hash}, ${isDemo})`
    await core`INSERT INTO core.account_site (account_id, site_id, role_id) VALUES (${id}, ${E2E_SITE}, ${role})`
  }
  await core`INSERT INTO core.account (id, full_name, password_hash, global_role) VALUES (${DEV}, ${DEV}, ${hash}, 'developer')`
  if (otherSite)
    await core`INSERT INTO core.account_site (account_id, site_id, role_id) VALUES (${TWO_SITES}, ${otherSite.id}, 'manager')`
})

test.afterAll(async () => {
  try {
    await removeAccounts()
  } finally {
    await core.end({ timeout: 5 })
  }
})

async function signedIn(browser: Browser, username: string): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ baseURL: BASE_URL })
  const res = await ctx.request.post('/api/auth/login', { data: { username, password: SECRET } })
  expect(res.status()).toBe(200)
  return { ctx, page: await ctx.newPage() }
}

/** Menu akun di bar atas. Diulang: klik sebelum halaman siap tidak membuka apa pun. */
async function openAccountMenu(page: Page, name: string) {
  const logout = page.getByRole('menuitem', { name: 'Keluar' })
  await expect(async () => {
    if (!(await logout.isVisible())) await page.getByRole('button', { name }).click()
    await expect(logout).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 60_000 })
}

const openPanel = async (page: Page, id: string) => {
  await page.getByRole('searchbox', { name: 'Cari nama atau username' }).fill(id)
  await page.getByRole('button', { name: `Atur ${id}`, exact: true }).click()
  return page.getByRole('dialog', { name: id })
}

test('buat akun, login pertama dipaksa ganti password, lalu masuk ke site-nya', async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, ADMIN)
  await page.goto(s('/alerts'))
  await openAccountMenu(page, ADMIN)
  await page.getByRole('menuitem', { name: 'Pengguna' }).click()
  await expect(page).toHaveURL(/\/users$/)

  await page.getByRole('button', { name: 'Tambah pengguna' }).click()
  const form = page.getByRole('dialog', { name: 'Tambah pengguna' })
  await form.getByLabel('Nama').fill('Orang Baru')
  await form.getByLabel('Username').fill(NEW)
  await form.getByRole('button', { name: 'Buat akun' }).click()
  await expect(form.getByRole('alert')).toContainText('Pilih role di minimal satu site')
  await pickOption(form.getByRole('combobox'), 'Dispatcher')
  await form.getByRole('button', { name: 'Buat akun' }).click()

  const issued = page.getByRole('dialog', { name: 'Password sementara' })
  const temporary = await issued.getByRole('textbox', { name: 'Password sementara' }).inputValue()
  expect(temporary.length).toBeGreaterThanOrEqual(12)
  await page.keyboard.press('Escape')
  await expect(issued).toBeVisible()
  await issued.getByRole('button', { name: 'Tutup' }).click()
  await expect(issued).toBeHidden()
  // bukan `toContain`: kalau gagal, isinya tercetak di laporan
  expect((await page.content()).includes(temporary)).toBe(false)
  await expect(page.getByRole('row', { name: /Orang Baru/ })).toContainText('Dispatcher')

  const fresh = await browser.newContext({ baseURL: BASE_URL })
  const tab = await fresh.newPage()
  await login(tab, NEW, temporary)
  await expect(tab).toHaveURL(/\/password$/)
  for (const path of [s('/live'), '/users', '/sites']) {
    await tab.goto(path)
    await expect(tab, path).toHaveURL(/\/password$/)
  }
  expect((await tab.request.get(s('/api/units'))).status()).toBe(403)
  expect((await tab.request.get('/api/users')).status()).toBe(403)

  const own = randomBytes(18).toString('base64url')
  await tab.getByLabel('Password sementara').fill(temporary)
  await tab.getByLabel(/^Password baru/).fill(own)
  await tab.getByLabel('Ulangi password baru').fill(own)
  await tab.getByRole('button', { name: 'Simpan password' }).click()
  await expect(tab).toHaveURL(new RegExp(`/${E2E_SITE}/`), { timeout: 60_000 })
  expect((await tab.request.get(s('/api/units'))).status()).toBe(200)
  await fresh.close()
  await ctx.close()
})

test('admin satu site: site lain tidak tampil, tombol reset akun dua site mati dengan alasan', async ({
  browser,
}) => {
  test.skip(!otherSite, 'Butuh dua site aktif: jalankan `make site-add SITE=wbn` dulu')
  const { ctx, page } = await signedIn(browser, ADMIN)
  await page.goto('/users')
  const panel = await openPanel(page, TWO_SITES)
  for (const name of ['Reset password', 'Nonaktifkan akun'])
    await expect(panel.getByRole('button', { name })).toBeDisabled()
  await expect(
    panel.getByText('Akun ini juga dipakai di site lain. Minta admin pusat yang mengubahnya.'),
  ).toBeVisible()
  await expect(panel.getByRole('combobox')).toHaveCount(1)
  const html = await page.content()
  expect(html.includes(otherSite?.name ?? '')).toBe(false)
  expect(html.includes(`${otherSite?.id.toUpperCase()}:`)).toBe(false)
  await ctx.close()
})

test('admin demo: halaman terbuka, semua tombol simpan mati, POST /api/users 403', async ({ browser }) => {
  const [row] = await core<{ on: boolean }[]>`SELECT quick_login_enabled AS on FROM core.app_setting`
  test.skip(!row?.on, 'Butuh saklar Masuk cepat menyala: akun demo tidak bisa masuk')
  const { ctx, page } = await signedIn(browser, DEMO)
  await page.goto('/users')
  await expect(page.getByRole('button', { name: 'Tambah pengguna' })).toBeDisabled()
  const panel = await openPanel(page, DISPATCHER)
  await expect(panel.getByText(/^Akun demo cuma bisa melihat/)).toBeVisible()
  for (const control of [
    panel.getByRole('combobox'),
    panel.getByRole('switch'),
    panel.getByRole('button', { name: 'Reset password' }),
    panel.getByRole('button', { name: 'Nonaktifkan akun' }),
  ])
    await expect(control).toBeDisabled()
  const res = await page.request.post('/api/users', {
    data: { username: NEW, fullName: 'x', grants: [{ siteId: E2E_SITE, roleId: 'dispatcher' }] },
  })
  expect(res.status()).toBe(403)
  await ctx.close()
})

test('dispatcher: /users 404', async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, DISPATCHER)
  await page.goto(s('/alerts'))
  await openAccountMenu(page, DISPATCHER)
  await expect(page.getByRole('menuitem', { name: 'Pengguna' })).toHaveCount(0)
  expect((await page.goto('/users'))?.status()).toBe(404)
  expect((await page.request.get('/api/users')).status()).toBe(403)
  await ctx.close()
})

test('akun dinonaktifkan saat tab terbuka: tab pindah ke /login dalam 60 detik', async ({ browser }) => {
  const off = await signedIn(browser, OFF)
  await off.page.goto(s('/live'))
  const users = await off.ctx.newPage()
  await users.goto('/users')
  await expect(users.getByRole('table', { name: 'Daftar pengguna' })).toBeVisible()

  const { ctx, page } = await signedIn(browser, ADMIN)
  await page.goto('/users')
  const panel = await openPanel(page, OFF)
  await panel.getByRole('button', { name: 'Nonaktifkan akun' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Nonaktifkan akun' }).click()
  await expect(panel.getByRole('button', { name: 'Aktifkan akun' })).toBeVisible()
  await Promise.all([off.page, users].map((tab) => expect(tab).toHaveURL(/\/login/, { timeout: 60_000 })))

  // saran reset ada di konfirmasi mengaktifkan lagi
  await panel.getByRole('button', { name: 'Aktifkan akun' }).click()
  await expect(page.getByRole('alertdialog')).toContainText('reset juga password-nya')
  await off.ctx.close()
  await ctx.close()
})

test('selama menyimpan semua ubahan tertahan, dan tiap ubahan cuma mengirim isian yang diubah', async ({
  browser,
}) => {
  const { ctx, page } = await signedIn(browser, ADMIN)
  const sent: unknown[] = []
  const held: (() => void)[] = []
  await page.route('**/api/users/*/sites/*', async (route) => {
    sent.push(route.request().postDataJSON())
    await new Promise<void>((go) => held.push(go))
    await route.continue()
  })
  await page.goto('/users')
  const panel = await openPanel(page, DISPATCHER)
  const role = panel.getByRole('combobox')
  const access = panel.getByRole('switch')
  const confirming = page.getByRole('alertdialog')

  // Enter dua kali cepat: bukan klik, jadi tidak tertahan oleh penahan klik panel
  await role.click()
  await page.getByRole('textbox', { name: 'Cari' }).fill('Manajemen')
  await page.getByRole('textbox', { name: 'Cari' }).evaluate((input) => {
    for (let i = 0; i < 2; i++)
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  })
  await expect.poll(() => held.length).toBe(1)
  await expect(panel.locator('[aria-busy="true"]')).toBeVisible()
  await access.click()
  await panel.getByRole('button', { name: 'Reset password' }).click()
  await role.click()
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await expect(confirming).toBeHidden()

  // muat ulang daftar ditahan: baris baru harus datang dari jawaban simpan, bukan dari GET
  let reload = () => {}
  const reloadHeld = new Promise<void>((go) => {
    reload = go
  })
  await page.route('**/api/users', async (route) => {
    await reloadHeld
    await route.continue()
  })
  held[0]?.()
  await expect(role).toContainText('Manajemen')
  await expect(panel.locator('[aria-busy="true"]')).toHaveCount(0)
  reload()

  // role diganti admin lain selama konfirmasi terbuka, dan daftar sempat dimuat ulang
  await access.click()
  await expect(confirming).toBeVisible()
  await core`UPDATE core.account_site SET role_id = 'safety' WHERE account_id = ${DISPATCHER} AND site_id = ${E2E_SITE}`
  const label = page.locator('[role=combobox]', { hasText: 'Safety' })
  await expect(label).toHaveCount(1, { timeout: 45_000 })
  await confirming.getByRole('button', { name: 'Cabut akses' }).click()
  await expect.poll(() => held.length).toBe(2)
  held[1]?.()
  await expect(confirming).toBeHidden()
  await expect(access).not.toBeChecked()
  expect(sent).toEqual([{ roleId: 'manager' }, { isActive: false }])
  await expect(role).toContainText('Safety')
  await ctx.close()
})

test('offline: pesan langsung tampil, panel bisa dipakai lagi, tidak ada yang terkirim sendiri saat tersambung', async ({
  browser,
}) => {
  const { ctx, page } = await signedIn(browser, ADMIN)
  await page.goto('/users')
  let panel = await openPanel(page, TWO_SITES)
  const role = panel.getByRole('combobox')
  await expect(role).toContainText('Manajemen')
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET' && r.url().includes('/api/users')) writes.push(r.method())
  })
  const dropped = page.getByText('Koneksi ke server putus. Cek jaringan lalu coba lagi.')

  await ctx.setOffline(true)
  await pickOption(role, 'Safety')
  await expect(dropped).toBeVisible()
  // muncul sebelum muat ulang daftar selesai, bukan sesudahnya
  await expect(panel.locator('[aria-busy="true"]')).toBeVisible()
  await expect(panel.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 20_000 })
  await expect(dropped).toHaveCount(1)
  await page.keyboard.press('Escape')

  // dialog tambah menulis galatnya sendiri, tanpa toast kedua
  await page.getByRole('button', { name: 'Tambah pengguna' }).click()
  const form = page.getByRole('dialog', { name: 'Tambah pengguna' })
  await form.getByLabel('Nama').fill('Orang Offline')
  await form.getByLabel('Username').fill(NEW)
  await pickOption(form.getByRole('combobox'), 'Dispatcher')
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 20_000 })
  await form.getByRole('button', { name: 'Buat akun' }).click()
  await expect(form.getByRole('alert')).toContainText('Koneksi ke server putus')
  await expect(dropped).toHaveCount(1)
  await form.getByRole('button', { name: 'Batal' }).click()

  expect(writes).toEqual(['PUT', 'POST'])
  const reloaded = page.waitForResponse('**/api/users')
  await ctx.setOffline(false)
  await reloaded
  await page.waitForTimeout(2_000)
  expect(writes).toEqual(['PUT', 'POST'])
  panel = await openPanel(page, TWO_SITES)
  await expect(panel.getByRole('combobox')).toContainText('Manajemen')
  await pickOption(panel.getByRole('combobox'), 'Safety')
  await expect(panel.getByRole('combobox')).toContainText('Safety')
  await ctx.close()
})

test('batal di konfirmasi yang dibuka dari dropdown: fokus kembali ke dropdown itu', async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, DEV)
  await page.goto('/users')
  const panel = await openPanel(page, DISPATCHER)
  const role = panel.getByRole('combobox', { name: 'Role semua site' })
  await pickOption(role, 'Admin pusat')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Batal' }).click()
  await expect(role).toBeFocused()
  await ctx.close()
})

test('30 baris: halaman berikut, saringan kembali ke halaman 1, daftar memendek, muat ulang gagal', async ({
  browser,
}) => {
  const { ctx, page } = await signedIn(browser, ADMIN)
  let total = 30
  await page.route('**/api/users', async (route) => {
    if (total === 0)
      return route.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: 'x' } } })
    const { data } = (await (await route.fetch()).json()) as { data: { users: { id: string }[] } }
    const users = Array.from({ length: total }, (_, i) => {
      const id = `baris-${String(i + 1).padStart(2, '0')}`
      return { ...data.users[0], id, fullName: id }
    })
    await route.fulfill({ json: { data: { ...data, users } } })
  })
  await page.goto('/users')
  const next = page.getByRole('button', { name: 'Halaman berikutnya' })
  await expect(page.getByText('1 sampai 25 dari 30')).toBeVisible()
  await next.click()
  await expect(page.getByText('26 sampai 30 dari 30')).toBeVisible()
  await expect(next).toBeDisabled()

  const search = page.getByRole('searchbox', { name: 'Cari nama atau username' })
  await search.fill('baris')
  await expect(page.getByText('1 sampai 25 dari 30')).toBeVisible()
  await next.click()
  total = 26
  await expect(page.getByText('26 sampai 26 dari 26')).toBeVisible({ timeout: 45_000 })
  total = 10
  await expect(page.getByText('1 sampai 10 dari 10')).toBeVisible({ timeout: 45_000 })

  total = 0
  await expect(page.getByText(/^Daftar belum bisa diperbarui/)).toBeVisible({ timeout: 60_000 })
  await expect(page.getByRole('row', { name: /baris-01/ })).toBeVisible()
  await ctx.close()
})
