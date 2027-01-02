import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { BASE_URL, INDONESIAN, PASSWORD, s } from './helpers'
import { approveP2h, submitFitCheck, waitTabletMain } from './tablet-helpers'

// Dua bahasa (docs/06-design-system.md bagian 9): default Indonesia, tombol tersimpan, semua layar & server ikut.

const PAGES = [
  '/live',
  '/units',
  '/units/DT-103',
  '/overview',
  '/performance',
  '/dispatch',
  '/dispatch?tab=setting',
  '/shifts',
  '/site',
  '/site/editor',
  '/alerts',
  '/attendance',
  '/chat',
  '/production',
  '/fuel',
  '/safety',
  '/maintenance',
  '/playback',
  '/cameras',
  '/reports',
  '/master',
  // tab selain default cuma muncul setelah diklik (label tab dalam bahasa Inggris)
  { path: '/master', tab: 'Material' },
  '/settings',
]

// Nama orang tidak diterjemahkan (mis. "Erwin Batubara" memuat kata Batubara), jadi dibuang sebelum dicek.
const PEOPLE = new Set(
  Object.values(
    JSON.parse(readFileSync(resolve(import.meta.dirname, '../data/master/operators.json'), 'utf8')) as Record<
      string,
      { name: string }[]
    >,
  )
    .flat()
    .map((p) => p.name),
)

// Nama material di label lokasi (mis. "Front A (Batubara)") adalah data master, tidak diterjemahkan.
const MATERIALS = Object.values(
  JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../data/master/commodity-profiles.json'), 'utf8'),
  ) as Record<string, { materials: { name: string }[] }>,
).flatMap((p) => p.materials.map((m) => `(${m.name})`))

async function loginEnglish(page: Page) {
  await page.context().addCookies([{ name: 'fms_lang', value: 'en', url: BASE_URL }])
  await page.goto('/login')
  await page.getByLabel('Username').fill('admin')
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Log in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

test('default Indonesia, tombol EN tersimpan setelah muat ulang', async ({ page }) => {
  await page.goto('/login')
  await expect(page.locator('html')).toHaveAttribute('lang', 'id')
  await expect(page.getByRole('button', { name: 'Masuk', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'EN', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Log in', exact: true })).toBeVisible()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await page.getByRole('button', { name: 'ID', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Masuk', exact: true })).toBeVisible()
})

test('pesan error server ikut bahasa', async ({ page }) => {
  await page.context().addCookies([{ name: 'fms_lang', value: 'en', url: BASE_URL }])
  await page.goto('/login')
  await page.getByLabel('Username').fill('dispatcher')
  await page.getByLabel('Password').fill('salah-banget')
  await page.getByRole('button', { name: 'Log in', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: /Wrong username or password/ })).toBeVisible()
  const res = await page.request.post('/api/auth/login', { data: {} })
  expect((await res.json()).error.message).toMatch(/not valid/)
})

test('semua layar control room berbahasa Inggris', async ({ page }) => {
  test.setTimeout(600_000)
  await loginEnglish(page)
  await page.goto('/cameras')
  await expect(page.getByRole('heading', { name: 'Unit dashcams' })).toBeVisible()
  // judul & keterangan Tindakan perbaikan diketik orang (data), tidak diterjemahkan
  const actions = (await (await page.request.get(s('/api/corrective-actions'))).json()).data as {
    title: string
    description: string | null
  }[]
  // isi chat juga teks bebas yang tampil apa adanya (seed demo punya balasan dispatcher berbahasa Indonesia)
  const convs = (await (await page.request.get(s('/api/conversations'))).json()).data as {
    lastBody: string | null
  }[]
  const userText = [
    ...actions.flatMap((a) => [a.title, a.description ?? '']),
    ...convs.map((c) => c.lastBody ?? ''),
  ].filter(Boolean)
  const problems: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error' && /hydrat/i.test(m.text()))
      problems.push(`hydration: ${m.text().slice(0, 200)}`)
  })
  for (const entry of PAGES) {
    const { path, tab } = typeof entry === 'string' ? { path: entry, tab: undefined } : entry
    await page.goto(path)
    if (tab) await page.getByRole('tab', { name: tab, exact: true }).click()
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
    await page.waitForTimeout(1500)
    // biome-ignore lint/performance/useDomNodeTextContent: butuh teks yang benar-benar tampil, per baris
    const lines = (await page.locator('body').innerText()).split('\n')
    for (const raw of lines) {
      let l = raw.replace(/\b(Area Disposal \w+( \d)?|Area Front \S+|Lereng Rawan Longsor \w+ \w+)/g, '')
      for (const name of [...PEOPLE, ...MATERIALS, ...userText])
        if (l.includes(name)) l = l.replaceAll(name, '')
      if (INDONESIAN.test(l)) problems.push(`${path}: ${l.slice(0, 120)}`)
    }
  }
  expect([...new Set(problems)]).toEqual([])
})

test('Excel laporan berbahasa Inggris', async ({ page }) => {
  await loginEnglish(page)
  const res = await page.request.get(s('/api/reports/production?format=xlsx&period=30d'))
  expect(res.ok()).toBeTruthy()
  const name = res.headers()['content-disposition'] ?? ''
  expect(name).toMatch(/daily-production-report/)
})

// PIN salah: sisa percobaan dihitung mundur (5x salah = jeda 30 detik; di sini cuma 2x supaya operator tidak tertahan)
test('tablet: pesan PIN salah berbahasa Inggris (393 px)', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 })
  await page.context().addCookies([{ name: 'fms_lang', value: 'en', url: BASE_URL }])
  await page.goto(s('/tablet'))
  await expect(page.getByText('Pair tablet with unit')).toBeVisible({ timeout: 60_000 })
  await page.getByRole('button', { name: /DZ-02/ }).click()
  await page.locator('button[aria-pressed]').first().click()
  for (let i = 0; i < 2; i++) {
    // di 393 px toast selebar layar menutupi tombol 0, dan kursor di atasnya menahan timer toast
    if (i > 0) await page.getByRole('button', { name: 'Close toast' }).first().click()
    const res = page.waitForResponse((r) => r.url().endsWith('/api/tablet/login'))
    for (const d of '0000') await page.getByRole('button', { name: d, exact: true }).click()
    expect((await res).status()).toBe(401)
  }
  await expect(page.getByText(/Wrong PIN, \d tries left\./).first()).toBeVisible()
  await page.screenshot({ path: 'output/e2e/i18n/tablet-pin-wrong-393.png' })
  // biome-ignore lint/performance/useDomNodeTextContent: butuh teks yang benar-benar tampil, per baris
  const text = await page.locator('body').innerText()
  expect(text.split('\n').filter((l) => INDONESIAN.test(l))).toEqual([])
})

test('tablet berbahasa Inggris dari pairing sampai layar utama dan End shift', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.context().addCookies([{ name: 'fms_lang', value: 'en', url: BASE_URL }])
  const noIndonesian = async () => {
    // biome-ignore lint/performance/useDomNodeTextContent: butuh teks yang benar-benar tampil, per baris
    const text = await page.locator('body').innerText()
    expect(text.split('\n').filter((l) => INDONESIAN.test(l))).toEqual([])
  }
  try {
    await page.goto(s('/tablet'))
    await expect(page.getByText('Pair tablet with unit')).toBeVisible()
    await page.screenshot({ path: 'output/e2e/i18n/tablet-pair.png' })
    await page.getByRole('button', { name: /DT-305/ }).click()
    await expect(page.getByText('Who is operating this unit?')).toBeVisible()
    await page.screenshot({ path: 'output/e2e/i18n/tablet-login.png' })
    await page
      .locator('button[aria-pressed]')
      .filter({ hasText: /operator/i })
      .first()
      .click()
    for (const d of '1234') await page.getByRole('button', { name: d, exact: true }).click()
    await expect(page.getByRole('button', { name: 'All safe' })).toBeVisible()
    await page.screenshot({ path: 'output/e2e/i18n/tablet-p2h.png' })
    await page.getByRole('button', { name: 'All safe' }).click()
    // HM awal wajib dan tidak boleh di bawah HM terakhir unit: pakai petunjuk dari state tablet
    const lastHm = await page.evaluate(async (url) => {
      const r = await fetch(url)
      return r.ok ? ((await r.json()).data?.p2h?.lastHm ?? 0) : 0
    }, s('/api/tablet/state'))
    const start = Math.ceil(lastHm)
    await page.locator('#p2h-hm').fill(String(start))
    await page.getByRole('button', { name: 'Send P2H', exact: true }).click()
    await expect(page.getByText('Welcome,', { exact: false })).toBeVisible({ timeout: 30_000 })
    await page.screenshot({ path: 'output/e2e/i18n/tablet-fit-check.png' })
    await noIndonesian()
    await submitFitCheck(page, 'en')
    await expect(page.getByRole('status', { name: 'Waiting for P2H approval' })).toBeVisible({
      timeout: 30_000,
    })
    await noIndonesian()
    await approveP2h(page, 'en')
    // satu-satunya jalan keluar operator adalah End of shift (Menu tidak punya Log out)
    await waitTabletMain(page, 'End of shift')
    // DT-305 tidak punya fleet: kartu penugasan menunggu dispatcher, tanpa Start work
    const card = page.getByRole('region', { name: 'Assignment' })
    await expect(card).toContainText('Waiting for dispatcher instructions', { timeout: 30_000 })
    await expect(card.getByRole('button', { name: 'Start work' })).toHaveCount(0)
    await page.screenshot({ path: 'output/e2e/i18n/tablet-assignment.png' })
    await noIndonesian()
    const endBtn = page.getByRole('button', { name: /^End of shift/ })
    await page.getByRole('button', { name: 'Menu', exact: true }).click()
    await page.waitForTimeout(800)
    await page.screenshot({ path: 'output/e2e/i18n/tablet-menu.png' })
    await expect(page.getByRole('group', { name: 'Language' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Log out' })).toHaveCount(0)
    await noIndonesian()
    await page.getByRole('dialog', { name: 'Menu' }).getByRole('button', { name: 'Close' }).click()

    await endBtn.click()
    const confirm = page.getByRole('alertdialog', { name: 'End the shift now?' })
    await expect(confirm).toBeVisible()
    await noIndonesian()
    await confirm.getByRole('button', { name: 'Yes, enter final HM' }).click()
    const hm = page.locator('#shift-end-hm')
    await expect(hm).toBeVisible({ timeout: 15_000 })
    await page.waitForTimeout(500)
    await page.screenshot({ path: 'output/e2e/i18n/tablet-shift-end.png' })
    await noIndonesian()
    await hm.fill(String(start + 1))
    await page.getByRole('button', { name: 'End shift', exact: true }).click()
    await expect(page.getByText(/^Thank you, .*Standby\.$/)).toBeVisible({ timeout: 15_000 })
    await page.screenshot({ path: 'output/e2e/i18n/tablet-shift-done.png' })
    await noIndonesian()
    await page.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(page.getByText('Who is operating this unit?')).toBeVisible()
  } finally {
    await page
      .context()
      .request.post(s('/api/tablet/logout'))
      .catch(() => {})
  }
})
