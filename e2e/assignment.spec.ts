import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test'
import { BASE_URL, PASSWORD, s } from './helpers'
import { releaseTablet, startTabletShift, tabletState, waitLive, waitTabletMain } from './tablet-helpers'

// Ready + Arahan penugasan: setelah P2H unit Standby S06 dengan kartu penugasan, Mulai kerja = Operasi.
// Papan Dispatch (1280) menampilkan lencana Siap + Belum diterima untuk truk yang dipegang operator tablet.
// Screenshot tiap langkah ke output/e2e/assignment/<unit>-<langkah>-<lebar>.png.
const VIEWPORTS = [
  { name: '1280', width: 1280, height: 800 },
  { name: '393', width: 393, height: 852 },
]

const shot = (page: Page, unit: string, step: string, vp: string) =>
  page.screenshot({ path: `output/e2e/assignment/${unit}-${step}-${vp}.png` })

async function noHorizontalOverflow(page: Page) {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }))
  expect(o.sw, `scrollWidth ${o.sw} > innerWidth ${o.iw}`).toBeLessThanOrEqual(o.iw)
}

async function dispatcherContext(browser: Browser): Promise<BrowserContext> {
  const ctx = await browser.newContext({ baseURL: BASE_URL, viewport: { width: 1280, height: 800 } })
  const res = await ctx.request.post('/api/auth/login', {
    data: { username: 'dispatcher', password: PASSWORD },
  })
  expect(res.ok()).toBeTruthy()
  return ctx
}

test.beforeAll(async ({ request }) => {
  await request.post('/api/auth/login', { data: { username: 'dispatcher', password: PASSWORD } })
  await request.post(s('/api/demo/speed'), { data: { paused: false, speed: 1 } })
  await request.post(s('/api/demo/reset'))
})

// unit yang ditahan (Standby S07) dilepas lagi oleh Demo reset
test.afterAll(async ({ request }) => {
  await request.post('/api/auth/login', { data: { username: 'dispatcher', password: PASSWORD } })
  await request.post(s('/api/demo/reset'))
})

for (const vp of VIEWPORTS) {
  test.describe(`arahan penugasan ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } })

    // unit yang ditahan tes lebar sebelumnya (DT-103) dilepas supaya tiap lebar mulai dari demo reset
    test.beforeAll(async ({ request }) => {
      await request.post('/api/auth/login', { data: { username: 'dispatcher', password: PASSWORD } })
      await request.post(s('/api/demo/reset'))
    })

    test(`DT-103: kartu fleet, Mulai kerja, lencana papan (${vp.name})`, async ({ page, browser }) => {
      const unit = 'DT-103'
      let board: BrowserContext | null = null
      try {
        await startTabletShift(page, unit)
        await waitTabletMain(page, 'Shift selesai')
        const state = await waitLive(page, 'standby', 'S06')
        expect(state.assignment.kind).toBe('fleet')
        const card = page.getByRole('region', { name: 'Penugasan', exact: true })
        await expect(card).toBeVisible()
        await expect(card).toContainText('Fleet EX-01')
        await expect(card).toContainText('EX-01')
        await expect(card).toContainText(state.assignment.load.name)
        await expect(card).toContainText(state.assignment.dump.name)
        await expect(page.getByRole('complementary').getByText('Standby: Menunggu perintah')).toBeVisible()
        // tombol Laporan Event tidak lagi menulis status (feedback 12 Nov), status cukup di panel kanan
        await expect(page.getByRole('button', { name: 'Laporan Event', exact: true })).toBeVisible()
        // meeting 11 Des: arahan yang belum diputuskan = popup besar di tengah yang mengunci layar, bukan di panel kanan
        const modal = page.getByRole('alertdialog', { name: 'Penugasan', exact: true })
        await expect(modal).toBeVisible()
        await expect(
          page.getByRole('complementary').getByRole('region', { name: 'Penugasan', exact: true }),
        ).toHaveCount(0)
        const box = await modal.boundingBox()
        const vw = page.viewportSize()?.width ?? 0
        expect(box?.width ?? 0, 'popup selebar layar (maks 960)').toBeGreaterThanOrEqual(
          Math.min(960, vw) - 48,
        )
        await page.keyboard.press('Escape')
        await expect(modal, 'Esc tidak menutup').toBeVisible()
        const start = page.getByRole('button', { name: 'Mulai kerja', exact: true })
        await expect(start).toBeInViewport()
        await noHorizontalOverflow(page)
        await page.waitForTimeout(1000)
        await shot(page, unit, 'card', vp.name)

        let truck = null
        if (vp.name === '1280') {
          board = await dispatcherContext(browser)
          const b = await board.newPage()
          await b.goto('/dispatch')
          truck = b.locator('article').filter({ hasText: unit }).first()
          await expect(truck).toContainText('Siap', { timeout: 30_000 })
          await expect(truck).toContainText('Belum diterima')
          await truck.scrollIntoViewIfNeeded()
          await shot(b, unit, 'board-before', vp.name)
        }

        await start.click()
        // kerja dimulai: Operasi, atau langsung antri muat di EX-01 (Delay D01). Demo reset tidak memindahkan truk,
        // jadi DT-103 ditahan di titik siklus mana pun saat login (bisa sudah di antrian loader); tidak bisa dibuat ketat
        // tanpa simulator memarkir ulang truk
        await expect
          .poll(
            async () => {
              const live = (await tabletState(page)).live
              return live?.st === 'operating' || (live?.st === 'delay' && live?.rs === 'D01')
                ? 'ok'
                : `${live?.st}/${live?.rs}`
            },
            { timeout: 30_000, intervals: [500, 1000] },
          )
          .toBe('ok')
        await expect(card).toHaveCount(0)
        // penugasan tetap di panel kanan dengan label per field, Shift selesai tetap terlihat
        const panel = page.getByRole('region', { name: 'Penugasan aktif' })
        await expect(panel).toBeVisible()
        // tanpa baris Alat muat: excavator sudah keluar dari data (fleet = front, 11 Des)
        for (const label of ['Front loading', 'Dumping point'])
          await expect(panel.getByText(label, { exact: true })).toBeVisible()
        await expect(panel).toContainText(state.assignment.dump.name)
        await expect(page.getByRole('button', { name: /^Shift selesai/ })).toBeInViewport()
        expect((await tabletState(page)).assignment.acknowledgedAt).not.toBeNull()
        await page.waitForTimeout(1000)
        await shot(page, unit, 'started', vp.name)

        if (truck) {
          await expect(truck).not.toContainText('Siap', { timeout: 15_000 })
          await expect(truck).not.toContainText('Belum diterima', { timeout: 15_000 })
          await shot(truck.page(), unit, 'board-after', vp.name)
        }

        // meeting 11 Des: perintah dispatch = popup besar di tengah yang mengunci layar sampai Terima
        board ??= await dispatcherContext(browser)
        const sent = await board.request.post(s('/api/dispatch/orders'), {
          data: { unitId: unit, kind: 'go_to_workshop' },
        })
        expect(sent.ok(), await sent.text()).toBeTruthy()
        const order = page.getByRole('alertdialog', { name: 'Perintah dari control room' })
        await expect(order).toBeVisible({ timeout: 15_000 })
        const ob = await order.boundingBox()
        expect(ob?.width ?? 0, 'popup perintah selebar layar (maks 960)').toBeGreaterThanOrEqual(
          Math.min(960, vw) - 48,
        )
        await page.keyboard.press('Escape')
        await expect(order, 'Esc tidak menutup').toBeVisible()
        await expect(
          page
            .getByRole('button', { name: /^(Ikut arah|Utara di atas)$/ })
            .click({ timeout: 1500, trial: true }),
          'peta di belakang terkunci (bar atas dan bawah tetap bisa dipakai)',
        ).rejects.toThrow()
        await noHorizontalOverflow(page)
        await shot(page, unit, 'order', vp.name)
        await order.getByRole('button', { name: 'Terima', exact: true }).click()
        await expect(order).toHaveCount(0)
      } finally {
        await board?.close()
        await releaseTablet(page)
      }
    })

    test(`DT-305: tanpa fleet, menunggu dispatcher (${vp.name})`, async ({ page }) => {
      const unit = 'DT-305'
      try {
        await startTabletShift(page, unit)
        await waitTabletMain(page, 'Shift selesai')
        const state = await waitLive(page, 'standby', 'S06')
        expect(state.assignment.kind).toBe('none')
        const card = page.getByRole('region', { name: 'Penugasan', exact: true })
        await expect(card).toContainText('Menunggu penugasan dari dispatcher')
        await expect(card.getByRole('button', { name: 'Mulai kerja' })).toHaveCount(0)
        await expect(card.getByRole('button', { name: 'Lapor kendala' })).toBeVisible()
        await noHorizontalOverflow(page)
        await page.waitForTimeout(1000)
        await shot(page, unit, 'card', vp.name)

        // Laporan Event: status sekarang di atas, tombol status aktif ditandai (aria-pressed + centang)
        await card.getByRole('button', { name: 'Lapor kendala' }).click()
        await expect(page.getByText('Status sekarang: Standby: Menunggu perintah')).toBeVisible()
        await page.getByRole('button', { name: /^D03 Isi fuel/ }).click()
        await waitLive(page, 'delay', 'D03')
        await page.getByRole('button', { name: /^Laporan Event/ }).click()
        await expect(page.getByText('Status sekarang: Delay: Isi fuel')).toBeVisible()
        await expect(page.getByRole('button', { name: /^D03 Isi fuel/ })).toHaveAttribute(
          'aria-pressed',
          'true',
        )
        await shot(page, unit, 'status-sheet', vp.name)
      } finally {
        await releaseTablet(page)
      }
    })
  })
}
