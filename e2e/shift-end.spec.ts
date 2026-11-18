import { expect, type Locator, type Page, test } from '@playwright/test'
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

/**
 * Lembar dan modal adalah lapisan `fixed inset-0` yang menggulir sendiri, jadi `scrollWidth` dokumen tidak melihat
 * isinya. Cek elemennya sendiri: tidak menggulir ke samping, dan semua tombol/input/teks utama ada di dalam lebar layar.
 */
async function layerFits(layer: Locator, label: string) {
  const r = await layer.evaluate((el) => {
    const iw = window.innerWidth
    const out: string[] = []
    if (el.scrollWidth > el.clientWidth)
      out.push(`layer scrollWidth ${el.scrollWidth} > clientWidth ${el.clientWidth}`)
    for (const c of el.querySelectorAll('button, input, p, dd, dt, h1, h2, label')) {
      const b = c.getBoundingClientRect()
      if (b.width === 0 && b.height === 0) continue
      if (b.left < -0.5 || b.right > iw + 0.5)
        out.push(
          `${c.tagName}${c.id ? `#${c.id}` : ''} "${(c.textContent ?? '').trim().slice(0, 30)}" x ${Math.round(b.left)}..${Math.round(b.right)} (lebar ${iw})`,
        )
    }
    return out
  })
  expect(r, `${label} keluar dari lebar layar`).toEqual([])
}

/** Isi tombol footer tidak boleh terpotong: semua teks/ikon di dalamnya ada di dalam kotak tombol (clip di atas tidak terlihat di scrollHeight). */
async function buttonContentInside(button: Locator, label: string) {
  const r = await button.evaluate((el) => {
    const box = el.getBoundingClientRect()
    const out: string[] = []
    if (el.scrollHeight > el.clientHeight)
      out.push(`scrollHeight ${el.scrollHeight} > clientHeight ${el.clientHeight}`)
    for (const c of el.querySelectorAll('span')) {
      const b = c.getBoundingClientRect()
      if (b.width === 0 || b.height === 0) continue
      if (b.top < box.top - 0.5 || b.bottom > box.bottom + 0.5)
        out.push(
          `"${(c.textContent ?? '').trim().slice(0, 30)}" y ${Math.round(b.top)}..${Math.round(b.bottom)} (tombol ${Math.round(box.top)}..${Math.round(box.bottom)})`,
        )
    }
    return out
  })
  expect(r, `${label} terpotong`).toEqual([])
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

        // tombol terlihat tanpa buka Menu (tablet: panel kanan, HP: bar atas). Menu sebelum Mulai kerja punya
        // "Keluar dari unit" (feedback 14 Nov); setelah kerja dimulai cuma Shift selesai
        const endBtn = page.getByRole('button', { name: /^Shift selesai/ })
        await expect(endBtn).toBeVisible()
        await noHorizontalOverflow(page)
        // R15: label tombol footer "Laporan Event" tidak terpotong di HP
        await buttonContentInside(page.getByRole('button', { name: /^Laporan Event/ }), 'tombol footer')
        await shot('01-main')
        await page.getByRole('button', { name: 'Menu', exact: true }).click()
        const menu = page.getByRole('dialog', { name: 'Menu' })
        await expect(menu).toBeVisible()
        await expect(menu.getByRole('button', { name: 'Keluar dari unit' })).toBeVisible()
        await layerFits(menu, 'Menu')
        await shot('02-menu')
        await menu.getByRole('button', { name: 'Tutup' }).click()
        await expect(menu).toBeHidden()

        // modal konfirmasi: Batal kembali ke layar utama, Ya membuka lembar HM akhir
        await endBtn.click()
        const confirmModal = page.getByRole('alertdialog', { name: 'Selesaikan shift sekarang?' })
        await expect(confirmModal).toBeVisible()
        await layerFits(confirmModal, 'modal konfirmasi Shift selesai')
        await shot('03a-confirm')
        await confirmModal.getByRole('button', { name: 'Batal' }).click()
        await expect(confirmModal).toBeHidden()
        await endBtn.click()
        await confirmModal.getByRole('button', { name: 'Ya, isi HM akhir' }).click()

        // lembar Shift selesai
        const sheet = page.getByRole('dialog', { name: 'Shift selesai' })
        const hm = sheet.locator('#shift-end-hm')
        await expect(hm).toBeVisible({ timeout: 15_000 })
        await expect(sheet.getByText('HM awal shift ini')).toBeVisible()
        await layerFits(sheet, 'lembar Shift selesai')
        await shot('03-sheet')

        // B3-2: Pakai HM terakhir mengisi angka yang lolos cek (tidak di bawah HM awal)
        await sheet.getByRole('button', { name: 'Pakai HM terakhir' }).click()
        await expect(hm).not.toHaveValue('')
        await expect(hm).toHaveAttribute('aria-invalid', 'false')

        // HM akhir di bawah HM awal: merah, tombol mati
        const submit = sheet.getByRole('button', { name: 'Selesai shift' })
        await hm.fill(String(start - 3))
        await expect(hm).toHaveAttribute('aria-invalid', 'true')
        await expect(submit).toBeDisabled()
        await expect(sheet.getByText(/lebih kecil dari HM awal/).first()).toBeVisible()
        await layerFits(sheet, 'lembar (HM di bawah awal)')
        await shot('04-hm-below')

        // selisih jauh lebih besar dari jam kerja: peringatan, perlu tekan kedua
        const endHm = start + 40
        await hm.fill(String(endHm))
        await expect(hm).toHaveAttribute('aria-invalid', 'false')
        await expect(sheet.getByText(/Selisih HM .* jam, padahal kerja/)).toBeVisible()
        await expect(submit).toBeEnabled()
        await layerFits(sheet, 'lembar (peringatan selisih)')
        await shot('05-gap-warning')
        await submit.click()
        const confirm = sheet.getByRole('button', { name: 'Ya, HM sudah benar' })
        await expect(confirm).toBeVisible()
        await layerFits(sheet, 'lembar (konfirmasi kedua)')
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

    test(`pesan dispatcher: unit diam modal pesan (Buka Chat); lembar lain terbuka jadi toast, klik buka modal, X menutup (${vp.name})`, async ({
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

        // unit diam setelah P2H (speed 0) tanpa lembar terbuka: modal pesan di tengah (B3-1), tanpa toast;
        // Buka Chat membuka layar Chat
        const parkedBody = `${body} (diam)`
        const sent0 = await request.post(`/api/conversations/unit:${UNIT}/messages`, {
          data: { body: parkedBody },
        })
        expect(sent0.ok()).toBeTruthy()
        const parkedModal = page.getByRole('dialog', { name: /^Pesan dari/ })
        await expect(parkedModal).toBeVisible({ timeout: 5000 })
        await expect(parkedModal.getByText(parkedBody)).toBeVisible()
        await expect(page.getByRole('status').filter({ hasText: parkedBody })).toHaveCount(0)
        await layerFits(parkedModal, 'modal pesan unit diam')
        await shot('08-chat-parked-modal')
        await parkedModal.getByRole('button', { name: 'Buka Chat' }).click()
        const chat = page.getByRole('dialog', { name: 'Chat control room' })
        await expect(chat).toBeVisible()
        await expect(chat.getByText(parkedBody)).toBeVisible()
        await chat.getByRole('button', { name: 'Tutup' }).click()

        // operator sedang di lembar lain (Menu): chat tidak merebut layar, tampil toast
        await page.getByRole('button', { name: 'Menu', exact: true }).click()
        await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible()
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
        // tumpukan toast sendiri tidak keluar dari lebar layar
        const rowBox = box
        if (rowBox) {
          expect(rowBox.x).toBeGreaterThanOrEqual(0)
          expect(rowBox.x + rowBox.width).toBeLessThanOrEqual(vp.width)
        }
        await shot('09-toast')

        // klik: modal berisi teks pesan
        await toast.getByRole('button').first().click()
        const modal = page.getByRole('dialog', { name: /^Pesan dari/ })
        await expect(modal).toBeVisible()
        await expect(modal.getByText(body)).toBeVisible()
        await layerFits(modal, 'modal toast')
        await shot('10-toast-modal')

        // tombol Tutup di modal menutup
        await modal.getByRole('button', { name: 'Tutup' }).click()
        await expect(modal).toBeHidden()
        await shot('11-toast-modal-closed')

        // X di toast sendiri menutup toast (pesan kedua supaya tidak bergantung pada toast pertama)
        const body2 = `${body} (kedua)`
        const sent2 = await request.post(`/api/conversations/unit:${UNIT}/messages`, {
          data: { body: body2 },
        })
        expect(sent2.ok()).toBeTruthy()
        const toast2 = page.getByRole('status').filter({ hasText: body2 })
        await expect(toast2).toBeVisible({ timeout: 5000 })
        await toast2.getByRole('button', { name: 'Tutup' }).click()
        await expect(toast2).toBeHidden()
      } finally {
        await releaseTablet(page)
      }
    })
  })
}
