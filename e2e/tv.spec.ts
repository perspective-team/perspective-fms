import { expect as baseExpect, test } from '@playwright/test'
import { coreDb, removeAccounts, secretHash, signedIn } from './accounts'

const expect = baseExpect.configure({ timeout: 30_000 })
const OWNER = 'e2e-tv-owner'
const core = coreDb()
let sites: { id: string; name: string }[] = []

test.beforeAll(async () => {
  await removeAccounts(core, [OWNER])
  sites = await core<{ id: string; name: string }[]>`
    SELECT id, name FROM core.site WHERE is_active ORDER BY sort`
  await core`INSERT INTO core.account (id, full_name, password_hash) VALUES (${OWNER}, ${OWNER}, ${await secretHash()})`
  for (const { id } of sites)
    await core`INSERT INTO core.account_site (account_id, site_id, role_id) VALUES (${OWNER}, ${id}, 'owner')`
})
test.afterAll(async () => {
  try {
    await removeAccounts(core, [OWNER])
  } finally {
    await core.end({ timeout: 5 })
  }
})

test('Sites overview: dibuka dari Semua site, tombol selalu sama dengan kartu yang tampil, pilihan diingat', async ({
  browser,
}) => {
  test.skip(sites.length < 2, 'Butuh dua site aktif')
  const { ctx, page } = await signedIn(browser, OWNER)
  try {
    await page.goto('/sites')
    await page.getByRole('link', { name: 'Sites overview' }).click()
    await expect(page).toHaveURL(/\/tv$/)
    const stage = page.getByRole('region', { name: 'Sites overview' })
    const cards = stage.locator('li[aria-labelledby^="tv-"]')
    const siteButtons = page.getByRole('group', { name: 'Site yang tampil' }).getByRole('button')
    const lit = page.getByRole('group', { name: 'Site yang tampil' }).locator('[aria-pressed="true"]')
    const count = (n: number) =>
      page.getByRole('group', { name: 'Kartu per layar' }).getByRole('button', { name: `${n}` })
    const most = Math.min(3, sites.length)
    await expect(cards).toHaveCount(most)
    await expect(siteButtons).toHaveCount(sites.length)

    await count(2).click()
    await expect(cards).toHaveCount(2)
    await expect(lit).toHaveCount(2)
    await count(1).click()
    await expect(cards).toHaveCount(1)
    const last = sites.at(-1) as { name: string }
    await siteButtons.last().click()
    await expect(cards.getByRole('heading')).toHaveText(last.name)
    await expect(count(1)).toHaveAttribute('aria-pressed', 'true')

    await page.reload()
    await expect(cards).toHaveCount(1)
    await expect(cards.getByRole('heading')).toHaveText(last.name)

    const rotate = page.getByRole('button', { name: 'Bergantian' })
    await rotate.click()
    await expect(cards.getByRole('heading')).not.toHaveText(last.name)
    await expect(cards).toHaveCount(1)
    await count(most).click()
    if (most === sites.length) await expect(rotate).toBeDisabled()

    // server tidak menjawab: angka lama tidak boleh terus tampil seperti angka sekarang
    await page.route('**/api/sites/tv', (r) => r.abort())
    await expect(page.getByText('Layar terputus dari server')).toBeVisible({ timeout: 60_000 })
    await page.unroute('**/api/sites/tv')
    await expect(cards).toHaveCount(most)
  } finally {
    await ctx.close()
  }
})

test('API: tanpa login 401; sesi Owner diperpanjang sekali, tidak di tiap bacaan', async ({
  browser,
  playwright,
}) => {
  const { ctx } = await signedIn(browser, OWNER)
  try {
    const first = await ctx.request.get('/api/sites/tv')
    expect(first.status()).toBe(200)
    expect(first.headers()['set-cookie']).toContain('fms_session=')
    const again = await ctx.request.get('/api/sites/tv')
    expect(again.status()).toBe(200)
    expect(again.headers()['set-cookie']).toBeUndefined()
    const anon = await playwright.request.newContext({ baseURL: new URL(first.url()).origin })
    expect((await anon.get('/api/sites/tv')).status()).toBe(401)
    await anon.dispose()
  } finally {
    await ctx.close()
  }
})
