import { expect, type Page, test } from '@playwright/test'
import { PASSWORD, releaseTablet, startTabletShift, waitTabletMain } from './tablet-helpers'

// Shift selesai + HM akhir dan toast tablet. Unit DT-306 (i18n.spec.ts pakai DT-305); setiap tes menutup sesinya.
// Screenshot tiap langkah ke output/screenshots/e2e-shift-end-*.png untuk dicek mata.
const UNIT = 'DT-306'
const VIEWPORTS = [
  { name: '1280', width: 1280, height: 800 },
  { name: '393', width: 393, height: 852 },
]

const shotPath = (vp: string, step: string) => `output/screenshots/e2e-shift-end-${vp}-${step}.png`

async function noHorizontalOverflow(page: Page) {
  const o = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    iw: window.innerWidth,
  }))
  expect(o.sw, `scrollWidth ${o.sw} > innerWidth ${o.iw}`).toBeLessThanOrEqual(o.iw)
}

for (const vp of VIEWPORTS) {
  test.describe(`tablet ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } })

    test(`Shift selesai: HM akhir, konfirmasi selisih besar, layar selesai (${vp.name})`, async ({
      page,
    }) => {
      const shot = (step: string) => page.screenshot({ path: shotPath(vp.name, step) })
      try {
        const start = await startTabletShift(page, UNIT)
        await waitTabletMain(page, 'Shift selesai')
        await page.waitForTimeout(1500)

        // tombol terlihat di bar atas tanpa buka Menu; Menu tidak punya Keluar
        const endBtn = page.getByRole('button', { name: /^Shift selesai/ })
        await expect(endBtn).toBeVisible()
        await noHorizontalOverflow(page)
        await shot('01-main')
        await page.getByRole('button', { name: 'Menu', exact: true }).click()
        const menu = page.getByRole('dialog', { name: 'Menu' })
        await expect(menu).toBeVisible()
        await expect(menu.getByRole('button', { name: /Keluar/ })).toHaveCount(0)
        await expect(menu.getByText('Keluar')).toHaveCount(0)
        await noHorizontalOverflow(page)
        await shot('02-menu')
        await menu.getByRole('button', { name: 'Tutup' }).click()
        await expect(menu).toBeHidden()

        // lembar Shift selesai
        await endBtn.click()
        const sheet = page.getByRole('dialog', { name: 'Shift selesai' })
        const hm = sheet.locator('#shift-end-hm')
        await expect(hm).toBeVisible({ timeout: 15_000 })
        await expect(sheet.getByText('HM awal shift ini')).toBeVisible()
        await noHorizontalOverflow(page)
        await shot('03-sheet')

        // HM akhir di bawah HM awal: merah, tombol mati
        const submit = sheet.getByRole('button', { name: 'Selesai shift' })
        await hm.fill(String(start - 3))
        await expect(hm).toHaveAttribute('aria-invalid', 'true')
        await expect(submit).toBeDisabled()
        await expect(sheet.getByText(/lebih kecil dari HM awal/).first()).toBeVisible()
        await noHorizontalOverflow(page)
        await shot('04-hm-below')

        // selisih jauh lebih besar dari jam kerja: peringatan, perlu tekan kedua
        const endHm = start + 40
        await hm.fill(String(endHm))
        await expect(hm).toHaveAttribute('aria-invalid', 'false')
        await expect(sheet.getByText(/Selisih HM .* jam, padahal kerja/)).toBeVisible()
        await expect(submit).toBeEnabled()
        await shot('05-gap-warning')
        await submit.click()
        const confirm = sheet.getByRole('button', { name: 'Ya, HM sudah benar' })
        await expect(confirm).toBeVisible()
        await noHorizontalOverflow(page)
        await shot('06-gap-confirm')
        await confirm.click()

        // layar selesai: durasi dan HM
        await expect(page.getByText(/^Terima kasih, .*Standby\.$/)).toBeVisible({ timeout: 15_000 })
        const summary = page.getByRole('region', { name: 'Ringkasan shift' })
        await expect(summary.locator('dt', { hasText: 'Durasi kerja' }).locator('+ dd')).toHaveText(/\d/)
        await expect(summary.locator('dt', { hasText: /^HM awal$/ }).locator('+ dd')).toHaveText(`${start},0`)
        await expect(summary.locator('dt', { hasText: /^HM akhir$/ }).locator('+ dd')).toHaveText(
          `${endHm},0`,
        )
        await noHorizontalOverflow(page)
        await shot('07-done')

        // Selesai: kembali ke layar masuk unit, sesi tertutup (401)
        await page.getByRole('button', { name: 'Selesai', exact: true }).click()
        await expect(page.getByText('Siapa yang mengoperasikan unit ini?')).toBeVisible()
        await noHorizontalOverflow(page)
        await shot('08-login-screen')
        const state = await page.request.get('/api/tablet/state')
        expect(state.status()).toBe(401)
      } finally {
        await releaseTablet(page)
      }
    })

    test(`toast pesan dispatcher: muncul di atas tengah, klik buka modal, X menutup (${vp.name})`, async ({
      page,
      request,
    }) => {
      const shot = (step: string) => page.screenshot({ path: shotPath(vp.name, step) })
      const body = `Tes e2e toast ${vp.name} ${Date.now()}: cek kondisi jalan di ramp.`
      try {
        const login = await request.post('/api/auth/login', {
          data: { username: 'dispatcher', password: PASSWORD },
        })
        expect(login.ok()).toBeTruthy()

        await startTabletShift(page, UNIT)
        await waitTabletMain(page, 'Shift selesai')
        await page.waitForTimeout(1500)

        const sent = await request.post(`/api/conversations/unit:${UNIT}/messages`, { data: { body } })
        expect(sent.ok()).toBeTruthy()

        // toast muncul dalam 5 detik, posisi atas tengah
        const toast = page.getByRole('status').filter({ hasText: body })
        await expect(toast).toBeVisible({ timeout: 5000 })
        await expect(toast).toContainText('Pesan dari')
        const box = await toast.boundingBox()
        expect(box).not.toBeNull()
        if (box) {
          expect(box.y).toBeLessThan(100)
          expect(Math.abs(box.x + box.width / 2 - vp.width / 2)).toBeLessThan(20)
        }
        await noHorizontalOverflow(page)
        await shot('09-toast')

        // klik: modal berisi teks pesan
        await toast.getByRole('button').first().click()
        const modal = page.getByRole('dialog', { name: /^Pesan dari/ })
        await expect(modal).toBeVisible()
        await expect(modal.getByText(body)).toBeVisible()
        await noHorizontalOverflow(page)
        await shot('10-toast-modal')

        // tombol Tutup di modal menutup
        await modal.getByRole('button', { name: 'Tutup' }).click()
        await expect(modal).toBeHidden()
        await shot('11-toast-modal-closed')
      } finally {
        await releaseTablet(page)
      }
    })
  })
}
