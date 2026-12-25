import { expect, type Locator, test } from '@playwright/test'
import { releaseTablet, startTabletShift, waitLive, waitTabletMain } from './tablet-helpers'

// Chat di kiri (permintaan klien 24 Des). 1280: chat cuma menutup peta, tombol lain tetap bisa ditekan. 393: satu layar.
const UNIT = 'DT-301'

const box = async (l: Locator) => {
  const b = await l.boundingBox()
  expect(b).not.toBeNull()
  return b as NonNullable<typeof b>
}

for (const vp of [
  { name: '1280', width: 1280, height: 800 },
  { name: '393', width: 393, height: 852 },
]) {
  test.describe(`chat tablet ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } })

    test(`${UNIT}: tombol chat di kiri, lembar chat tidak menutup tombol lain (${vp.name})`, async ({
      page,
    }) => {
      test.setTimeout(180_000)
      try {
        await startTabletShift(page, UNIT)
        await waitTabletMain(page, 'Shift selesai')
        await waitLive(page, 'standby', 'S06')
        await page.getByRole('button', { name: 'Mulai kerja', exact: true }).click()
        await waitLive(page, 'operating')

        const chat = page.getByRole('button', { name: /^Chat/ })
        const event = page.getByRole('button', { name: /^Laporan Event/ })
        expect((await box(chat)).x).toBeLessThan((await box(event)).x)

        await chat.click()
        const sheet = page.getByRole('dialog', { name: 'Chat control room' })
        await expect(sheet).toBeVisible()
        const b = await box(sheet)
        await page.screenshot({ path: `output/e2e/tablet-chat-${vp.name}.png` })

        if (vp.width >= 1024) {
          expect(b.x).toBe(0)
          expect(b.x + b.width).toBeLessThan(vp.width * 0.65)
          // tanpa menutup chat dulu: speed kelihatan, Shift selesai dan Laporan Event bisa ditekan
          await expect(page.getByText('km/jam').first()).toBeInViewport()
          await page.getByRole('button', { name: /^Shift selesai/ }).click({ trial: true })
          await event.click()
          await expect(page.getByRole('dialog', { name: 'Laporan Event' })).toBeVisible()
        } else {
          expect(Math.round(b.width)).toBe(vp.width)
          expect(Math.round(b.height)).toBe(vp.height)
        }
      } finally {
        await releaseTablet(page)
      }
    })
  })
}
