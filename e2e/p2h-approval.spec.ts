import { expect as baseExpect, type Page, test } from '@playwright/test'
import { p2hToken } from './db'
import { login, s } from './helpers'
import {
  closeQr,
  dismissBanners,
  pairAndLogin,
  releaseTablet,
  submitFitCheck,
  tabletState,
  waitLive,
} from './tablet-helpers'

// mode dev menyiapkan route pertama kali sampai 10 detik
const expect = baseExpect.configure({ timeout: 30_000 })
const UNIT = 'DT-107'

async function sendP2h(page: Page) {
  await page.getByRole('button', { name: 'Semua aman' }).click()
  const { lastHm } = (await tabletState(page)).p2h
  await page.locator('#p2h-hm').fill(String(Math.ceil(lastHm ?? 0)))
  await page.getByRole('button', { name: 'Kirim P2H', exact: true }).click()
}

const row = (page: Page) => page.getByRole('row').filter({ hasText: UNIT })

test('P2H: ditolak, isi ulang, disetujui, lalu softcopy terbuka dari QR tanpa login', async ({
  browser,
}, info) => {
  const shot = (page: Page, name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) })
  const tabletCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const roomCtx = await browser.newContext({ viewport: { width: 1600, height: 960 } })
  const phoneCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    storageState: undefined,
  })
  const tablet = await tabletCtx.newPage()
  const room = await roomCtx.newPage()
  try {
    await pairAndLogin(tablet, UNIT)
    await sendP2h(tablet)
    await submitFitCheck(tablet)
    const waiting = tablet.getByRole('status', { name: 'Menunggu approval P2H' })
    await expect(waiting).toBeVisible()
    await expect(tablet.getByRole('button', { name: /Mulai kerja/ })).toHaveCount(0)
    await dismissBanners(tablet)
    await shot(tablet, '1-tablet-menunggu')
    // server juga menahan, bukan cuma layarnya
    const start = await tabletCtx.request.post(s('/api/tablet/start-work'))
    expect([start.status(), (await start.json()).error.code]).toEqual([409, 'P2H_WAITING'])

    await login(room, 'admin')
    await room.goto(s('/p2h'))
    await expect(row(room)).toBeVisible()
    await shot(room, '2-antrean')
    await row(room)
      .getByRole('button', { name: `Buka P2H ${UNIT}` })
      .click()
    const sheet = room.getByTestId('p2h-approval-sheet')
    await expect(sheet.getByRole('button', { name: 'Setujui', exact: true })).toBeEnabled()
    await shot(room, '3-rincian')
    await sheet.getByRole('button', { name: 'Tolak', exact: true }).click()
    const dialog = room.getByRole('dialog', { name: `Tolak P2H ${UNIT}?` })
    await expect(dialog.getByRole('button', { name: 'Tolak' })).toBeDisabled()
    await dialog.getByRole('textbox').fill('ban belum dicek')
    await dialog.getByRole('button', { name: 'Tolak' }).click()
    await expect(sheet.getByText('Ditolak', { exact: true })).toBeVisible()
    // Escape bisa jatuh ke dialog yang sedang menutup, jadi tombolnya, dan lacinya dipastikan hilang
    await sheet.getByRole('button', { name: 'Close' }).click()
    await expect(sheet).toBeHidden()
    await expect(row(room)).toHaveCount(0)

    // tablet balik ke form P2H dengan alasannya, form bugar tidak diulang
    await expect(tablet.getByRole('alert').filter({ hasText: 'ban belum dicek' })).toBeVisible()
    await shot(tablet, '4-tablet-ditolak')
    await sendP2h(tablet)
    await expect(waiting).toBeVisible()

    await row(room)
      .getByRole('button', { name: `Buka P2H ${UNIT}` })
      .click()
    await sheet.getByRole('button', { name: 'Setujui', exact: true }).click()
    await expect(sheet.getByRole('img', { name: `QR softcopy P2H ${UNIT}` })).toBeVisible()
    await shot(room, '5-disetujui')
    const qr = tablet.getByRole('dialog', { name: 'QR P2H' })
    await expect(qr).toBeVisible()
    await expect(qr.getByRole('img')).toHaveJSProperty('complete', true)
    await dismissBanners(tablet)
    await shot(tablet, '6-tablet-qr')
    await waitLive(tablet, 'standby', 'S06')
    await closeQr(tablet, qr.getByRole('button', { name: 'Tutup' }))

    const link = s(`/p2h-doc/${await p2hToken(UNIT)}`)
    const phone = await phoneCtx.newPage()
    await phone.goto(link)
    await expect(phone.getByRole('heading', { name: UNIT })).toBeVisible()
    await expect(phone.getByText('Berlaku', { exact: true })).toBeVisible()
    await phone.screenshot({ path: info.outputPath('7-softcopy.png'), fullPage: true })
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

    await sheet.getByRole('button', { name: 'Close' }).click()
    await expect(sheet).toBeHidden()
    await room.getByRole('tab', { name: 'Riwayat' }).click()
    // terbaru di atas; percobaan sebelumnya di hari yang sama ikut terlihat
    await expect(row(room).nth(0)).toContainText('Disetujui')
    await expect(row(room).nth(1)).toContainText('Ditolak')
    await shot(room, '8-riwayat')

    await releaseTablet(tablet)
    await phone.reload()
    await expect(phone.getByText('Sudah tidak berlaku')).toBeVisible()
    expect((await phone.goto(link.slice(0, -1) + (link.endsWith('A') ? 'Q' : 'A')))?.status()).toBe(404)
  } finally {
    await releaseTablet(tablet)
    await Promise.all([tabletCtx.close(), roomCtx.close(), phoneCtx.close()])
  }
})
