import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test'
import { BASE_URL, PASSWORD } from './helpers'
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
  await request.post('/api/demo/speed', { data: { paused: false, speed: 1 } })
  await request.post('/api/demo/reset')
})

// unit yang ditahan (Standby S07) dilepas lagi oleh Demo reset
test.afterAll(async ({ request }) => {
  await request.post('/api/auth/login', { data: { username: 'dispatcher', password: PASSWORD } })
  await request.post('/api/demo/reset')
})

for (const vp of VIEWPORTS) {
  test.describe(`arahan penugasan ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } })

    // unit yang ditahan tes lebar sebelumnya (EX-01, DT-103) dilepas supaya tiap lebar mulai dari demo reset
    test.beforeAll(async ({ request }) => {
      await request.post('/api/auth/login', { data: { username: 'dispatcher', password: PASSWORD } })
      await request.post('/api/demo/reset')
    })

    test(`DT-103: kartu fleet, Mulai kerja, lencana papan (${vp.name})`, async ({ page, browser }) => {
      const unit = 'DT-103'
      let board: BrowserContext | null = null
      try {
        await startTabletShift(page, unit)
        await waitTabletMain(page, 'Shift selesai')
        const s = await waitLive(page, 'standby', 'S06')
        expect(s.assignment.kind).toBe('fleet')
        const card = page.getByRole('region', { name: 'Arahan penugasan' })
        await expect(card).toBeVisible()
        await expect(card).toContainText('Fleet EX-01')
        await expect(card).toContainText('EX-01')
        await expect(card).toContainText(s.assignment.load.name)
        await expect(card).toContainText(s.assignment.dump.name)
        await expect(page.getByRole('complementary').getByText('Standby: Menunggu perintah')).toBeVisible()
        // tombol Problem productivity menulis status lengkap: "Sekarang: Standby: Menunggu perintah"
        await expect(page.getByRole('button', { name: /Problem productivity/ })).toContainText(
          'Standby: Menunggu perintah',
        )
        // kartu ada di panel kanan (HP: di bawah peta), bukan menutupi peta; 1280x800 muat tanpa gulir
        await expect(
          page.getByRole('complementary').getByRole('region', { name: 'Arahan penugasan' }),
        ).toBeVisible()
        if (vp.name === '1280') {
          const aside = await page
            .getByRole('complementary')
            .evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight }))
          expect(aside.sh, 'panel kanan perlu digulir').toBeLessThanOrEqual(aside.ch)
        }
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
        for (const label of ['Alat muat', 'Titik muat', 'Titik buang'])
          await expect(panel.getByText(label, { exact: true })).toBeVisible()
        await expect(panel).toContainText(s.assignment.dump.name)
        await expect(page.getByRole('button', { name: /^Shift selesai/ })).toBeInViewport()
        expect((await tabletState(page)).assignment.acknowledgedAt).not.toBeNull()
        await page.waitForTimeout(1000)
        await shot(page, unit, 'started', vp.name)

        if (truck) {
          await expect(truck).not.toContainText('Siap', { timeout: 15_000 })
          await expect(truck).not.toContainText('Belum diterima', { timeout: 15_000 })
          await shot(truck.page(), unit, 'board-after', vp.name)
        }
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
        const s = await waitLive(page, 'standby', 'S06')
        expect(s.assignment.kind).toBe('none')
        const card = page.getByRole('region', { name: 'Arahan penugasan' })
        await expect(card).toContainText('Menunggu arahan dispatcher')
        await expect(card.getByRole('button', { name: 'Mulai kerja' })).toHaveCount(0)
        await expect(card.getByRole('button', { name: 'Lapor kendala' })).toBeVisible()
        await noHorizontalOverflow(page)
        await page.waitForTimeout(1000)
        await shot(page, unit, 'card', vp.name)

        // Problem productivity: status sekarang di atas, tombol status aktif ditandai (aria-pressed + centang)
        await card.getByRole('button', { name: 'Lapor kendala' }).click()
        await expect(page.getByText('Status sekarang: Standby: Menunggu perintah')).toBeVisible()
        await page.getByRole('button', { name: 'Isi BBM', exact: true }).click()
        await waitLive(page, 'delay', 'D03')
        await page.getByRole('button', { name: /Problem productivity/ }).click()
        await expect(page.getByText('Status sekarang: Delay: Isi BBM')).toBeVisible()
        await expect(page.getByRole('button', { name: 'Isi BBM', exact: true })).toHaveAttribute(
          'aria-pressed',
          'true',
        )
        await shot(page, unit, 'status-sheet', vp.name)
      } finally {
        await releaseTablet(page)
      }
    })

    test(`EX-01: kartu alat muat, Mulai kerja (${vp.name})`, async ({ page }) => {
      const unit = 'EX-01'
      try {
        await startTabletShift(page, unit)
        await waitTabletMain(page, 'Shift selesai')
        const s = await waitLive(page, 'standby', 'S06')
        expect(s.assignment.kind).toBe('loader')
        const card = page.getByRole('region', { name: 'Arahan penugasan' })
        await expect(card).toContainText('Fleet EX-01')
        await expect(card).toContainText(`${s.assignment.trucks.length} truk`)
        await noHorizontalOverflow(page)
        await page.waitForTimeout(1000)
        await shot(page, unit, 'card', vp.name)
        await page.getByRole('button', { name: 'Mulai kerja', exact: true }).click()
        await waitLive(page, 'operating')
        await page.waitForTimeout(1000)
        await shot(page, unit, 'started', vp.name)
      } finally {
        await releaseTablet(page)
      }
    })
  })
}
