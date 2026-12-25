import { expect, type Locator, type Page, test } from '@playwright/test'
import { s } from './helpers'
import { PASSWORD, releaseTablet, startTabletShift, waitTabletMain } from './tablet-helpers'

// Shift selesai (HM akhir terisi HM sistem, boleh diganti) dan popup pesan tablet. Unit DT-306 (i18n.spec.ts pakai DT-305); setiap tes menutup sesinya.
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
        // Abel 16 Des: kolom HM akhir sudah terisi HM sistem, operator cukup mengganti kalau beda
        await expect(hm).not.toHaveValue('')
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
        const state = await page.request.get(s('/api/tablet/state'))
        expect(state.status()).toBe(401)
      } finally {
        await releaseTablet(page)
      }
    })

    test(`pesan dispatcher: popup besar di tengah, mengunci layar, balas cepat, Buka Chat, OK (${vp.name})`, async ({
      page,
      request,
    }) => {
      const shot = (step: string) => page.screenshot({ path: shotPath(vp.name, step) })
      const body = `Tes e2e pesan ${vp.name} ${Date.now()}: cek kondisi jalan di ramp.`
      try {
        const login = await request.post('/api/auth/login', {
          data: { username: 'dispatcher', password: PASSWORD },
        })
        expect(login.ok()).toBeTruthy()

        await startTabletShift(page, UNIT)
        await waitTabletMain(page, 'Shift selesai')
        await page.waitForTimeout(1500)

        // pesan masuk: popup besar di tengah (maks 960 px) yang mengunci layar
        const sent0 = await request.post(s(`/api/conversations/unit:${UNIT}/messages`), { data: { body } })
        expect(sent0.ok()).toBeTruthy()
        const modal = page.getByRole('alertdialog', { name: /^Pesan dari/ })
        await expect(modal).toBeVisible({ timeout: 5000 })
        await expect(modal.getByText(body)).toBeVisible()
        const box = await modal.boundingBox()
        expect(box).not.toBeNull()
        if (box) {
          expect(box.width).toBeLessThanOrEqual(960)
          // tablet: jauh lebih lebar dari kartu notifikasi biasa (560 px); HP: hampir selebar layar
          expect(box.width).toBeGreaterThan(Math.min(700, vp.width - 40))
          expect(box.height).toBeLessThanOrEqual(vp.height)
          expect(Math.abs(box.x + box.width / 2 - vp.width / 2)).toBeLessThan(20)
        }
        await layerFits(modal, 'modal pesan')
        await noHorizontalOverflow(page)
        await shot('08-chat-modal')
        // template balasan dari server tampil di popup
        await expect(modal.getByRole('heading', { name: 'Balas cepat' })).toBeVisible()
        await expect(modal.getByRole('button', { name: 'Siap, laksanakan' })).toBeVisible()
        // latar terkunci: tombol layar utama di belakang tidak bisa ditekan
        await expect(
          page.getByRole('button', { name: 'Menu', exact: true }).click({ timeout: 1500, trial: true }),
        ).rejects.toThrow()

        // tidak tertutup sendiri (jenis lain 5 detik), Esc tidak menutup
        await page.waitForTimeout(6000)
        await page.keyboard.press('Escape')
        await expect(modal).toBeVisible()

        // Buka Chat membuka layar Chat
        await modal.getByRole('button', { name: 'Buka Chat' }).click()
        const chat = page.getByRole('dialog', { name: 'Chat control room' })
        await expect(chat).toBeVisible()
        await expect(chat.getByText(body)).toBeVisible()
        await chat.getByRole('button', { name: 'Tutup' }).click()

        // lembar lain terbuka (Menu): pesan tetap jadi modal di atasnya, Tutup menutup
        await page.getByRole('button', { name: 'Menu', exact: true }).click()
        await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible()
        const body2 = `${body} (kedua)`
        const sent2 = await request.post(s(`/api/conversations/unit:${UNIT}/messages`), {
          data: { body: body2 },
        })
        expect(sent2.ok()).toBeTruthy()
        const modal2 = page.getByRole('alertdialog', { name: /^Pesan dari/ })
        await expect(modal2).toBeVisible({ timeout: 5000 })
        await expect(modal2.getByText(body2)).toBeVisible()
        await shot('09-chat-modal-over-menu')
        await modal2.getByRole('button', { name: 'OK', exact: true }).click()
        await expect(modal2).toBeHidden()
        await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible()
        await page.getByRole('dialog', { name: 'Menu' }).getByRole('button', { name: 'Tutup' }).click()

        // balas cepat: satu ketukan mengirim template, popup tertutup, pesan masuk ke percakapan unit
        const sent3 = await request.post(s(`/api/conversations/unit:${UNIT}/messages`), {
          data: { body: `${body} (ketiga)` },
        })
        expect(sent3.ok()).toBeTruthy()
        const modal3 = page.getByRole('alertdialog', { name: /^Pesan dari/ })
        await expect(modal3).toBeVisible({ timeout: 5000 })
        await modal3.getByRole('button', { name: 'Siap, laksanakan' }).click()
        await expect(modal3).toBeHidden()
        await expect
          .poll(async () => {
            const r = await request.get(s(`/api/conversations/unit:${UNIT}/messages`))
            const msgs = ((await r.json()).data ?? []) as { body: string; senderKind: string }[]
            return msgs.some((m) => m.senderKind === 'operator' && m.body === 'Siap, laksanakan')
          })
          .toBe(true)
      } finally {
        await releaseTablet(page)
      }
    })
  })
}
