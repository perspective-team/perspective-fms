import { randomBytes } from 'node:crypto'
import { expect, type Page, test } from '@playwright/test'
import { createDb } from '../packages/db/src/client'
import { addUser } from '../packages/db/src/seed/user'
import { coreDbUrl } from '../packages/db/src/site-db'
import { login } from './helpers'

// Role Owner: semua layar bawaannya bisa dibuka tanpa tombol ubah, tanpa satu pun request yang mengubah data.
const SITE = process.env.FMS_SITE || 'bka'
const OWNER = 'e2e-owner'
const password = randomBytes(12).toString('hex')

async function removeOwner(): Promise<void> {
  const sql = createDb(coreDbUrl(), { max: 1, applicationName: 'e2e-owner' })
  try {
    await sql`DELETE FROM core.account_site WHERE account_id = ${OWNER}`
    await sql`DELETE FROM core.account WHERE id = ${OWNER}`
  } finally {
    await sql.end({ timeout: 5 })
  }
}

test.beforeAll(async () => {
  const sql = createDb(coreDbUrl(), { max: 1, applicationName: 'e2e-owner' })
  try {
    await addUser(sql, SITE, {
      username: OWNER,
      role: 'owner',
      name: 'Owner E2E',
      title: null,
      password,
      same: false,
    })
  } finally {
    await sql.end({ timeout: 5 })
  }
})
test.afterAll(removeOwner)

/** Request yang mengubah data, selain login dan logout. */
function recordWrites(page: Page): string[] {
  const writes: string[] = []
  page.on('request', (r) => {
    if (!['GET', 'HEAD'].includes(r.method()) && !r.url().includes('/api/auth/'))
      writes.push(`${r.method()} ${new URL(r.url()).pathname}`)
  })
  return writes
}

test('owner melihat Fleet Update dan Breakdown tanpa tombol ubah, dan bisa logout', async ({ page }) => {
  const writes = recordWrites(page)
  await login(page, OWNER, password)
  await expect(page).toHaveURL(new RegExp(`/${SITE}/overview$`), { timeout: 60_000 })
  await page.goto(`/${SITE}/performance`)
  await expect(page.getByRole('heading', { name: 'Tindakan perbaikan' })).toBeVisible({ timeout: 60_000 })
  await expect(page.getByRole('button', { name: /^Tambah tindakan untuk/ })).toHaveCount(0)

  // alert yang sudah selesai memang tanpa tombol, jadi harus yang belum selesai
  const alerts = await page.request.get(`/${SITE}/api/alerts`)
  expect(alerts.status()).toBe(200)
  const { items } = (await alerts.json()).data as { items: { id: number; status: string }[] }
  const alert = items.find((a) => !['resolved', 'dismissed'].includes(a.status))
  if (!alert)
    throw new Error(
      'Tidak ada alert yang belum selesai di site ini. Jalankan simulator sampai ada alert baru.',
    )
  await page.goto(`/${SITE}/alerts?id=${alert.id}`)
  const drawer = page.getByRole('dialog')
  await expect(drawer.getByRole('heading', { name: 'Timeline' })).toBeVisible({ timeout: 60_000 })
  for (const name of ['Terima', 'Selesaikan', 'Catat', 'Tugaskan'])
    await expect(drawer.getByRole('button', { name, exact: true })).toHaveCount(0)
  await expect(drawer.getByRole('textbox')).toHaveCount(0)

  await page.goto(`/${SITE}/maintenance`)
  const done = page.getByRole('region', { name: 'Selesai' })
  await expect(done).toBeVisible({ timeout: 60_000 })
  await expect(page.locator('article').first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Lapor breakdown' })).toHaveCount(0)
  await expect(
    page.locator('article').getByRole('button').or(page.locator('article').getByRole('combobox')),
  ).toHaveCount(0)

  // penjaga sebenarnya: server
  const post = await page.request.post(`/${SITE}/api/alerts/${alert.id}/ack`, { data: {} })
  expect(post.status()).toBe(403)
  expect((await post.json()).error.message).toMatch(/^Role Owner hanya bisa melihat/)

  expect(writes).toEqual([])
  const out = await page.request.post('/api/auth/logout')
  expect(out.status()).toBe(200)
  await page.goto(`/${SITE}/overview`)
  await expect(page).toHaveURL(/\/login/)
})
