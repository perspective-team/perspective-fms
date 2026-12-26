import { expect as baseExpect, test } from '@playwright/test'
import { E2E_SITE, login, s } from './helpers'

// server dev mengompilasi halaman saat pertama dibuka: bisa lewat 5 detik bawaan
const expect = baseExpect.configure({ timeout: 60_000 })

const DROPPED = 'Koneksi ke server putus. Cek jaringan lalu coba lagi.'

test('control room offline: papan Dispatch yang sudah tampil tidak diganti layar galat', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto(s('/dispatch'))
  const board = page.getByRole('heading', { name: 'Tanpa fleet' })
  await expect(board).toBeVisible()
  let failedCalls = 0
  page.on('requestfailed', (r) => {
    if (r.url().endsWith('/api/dispatch/board')) failedCalls += 1
  })
  await page.context().setOffline(true)
  // muat ulang 20 detikan, plus dua kali coba lagi
  await expect.poll(() => failedCalls).toBeGreaterThanOrEqual(3)
  await page.waitForTimeout(1_000)
  await expect(board).toBeVisible()
  await expect(page.getByText('Data belum bisa dimuat')).toHaveCount(0)
  await expect(page.getByRole('banner').getByText('Terputus', { exact: true })).toBeVisible()
  await page.context().setOffline(false)
  await expect(page.getByRole('banner').getByText('Live', { exact: true })).toBeVisible()
})

test('permintaan gagal selama stream masih terbuka: bar atas menulis Terputus, lalu Live lagi', async ({
  page,
}) => {
  await login(page, 'dispatcher')
  await page.goto(s('/dispatch'))
  const bar = page.getByRole('banner')
  await expect(bar.getByText('Live', { exact: true })).toBeVisible()
  // stream yang sudah terbuka tidak kena: cuma permintaan baru yang gagal
  await page.route('**/api/**', (route) => route.abort('connectionfailed'))
  await expect(bar.getByText('Terputus', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Tanpa fleet' })).toBeVisible()
  await page.unroute('**/api/**')
  await expect(bar.getByText('Live', { exact: true })).toBeVisible()
})

test('tablet dibuka saat sinyal putus: layar galat, dan sesudah pulih P2H tidak terlewati', async ({
  page,
}) => {
  // state tiruan: tidak ada sesi tablet yang dibuka di database
  const state = {
    unit: { id: 'DT-201' },
    session: { id: 1 },
    operator: null,
    p2h: { done: false, template: null, lastHm: 100, prevHm: 100 },
    fitCheck: { done: false },
    live: null,
    shift: { date: '2026-12-25', code: 'day', theme: 'light' },
    assignment: { fleetName: null, task: null, loader: null, load: null, dump: null, material: null },
    messages: [],
    broadcasts: [],
    orders: [],
    breakdown: null,
    ritase: 0,
    ritaseToday: {
      operatorDay: 0,
      operatorShift: 0,
      unitDay: 0,
      shiftDate: '2026-12-25',
      shiftCode: 'DS',
      resetAt: '2026-12-25T22:00:00.000Z',
    },
  }
  let up = false
  await page.route('**/api/tablet/state', (route) =>
    up ? route.fulfill({ json: { data: state } }) : route.abort('internetdisconnected'),
  )
  await page.addInitScript((key) => localStorage.setItem(key, 'DT-201'), `fms.tablet.unit:${E2E_SITE}`)
  await page.goto(s('/tablet'))
  await expect(page.getByText(DROPPED)).toBeVisible()
  up = true
  await page.getByRole('button', { name: 'Coba lagi' }).click()
  await expect(page.getByRole('heading', { name: 'P2H DT-201' })).toBeVisible({ timeout: 15_000 })
})
