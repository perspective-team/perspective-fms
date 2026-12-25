import { expect, test } from '@playwright/test'
import { PASSWORD, s } from './helpers'
import {
  dismissBanners,
  releaseTablet,
  startTabletShift,
  tabletState,
  waitTabletMain,
} from './tablet-helpers'

// Pemandu arah tablet (S6): langkah di state, kartu arahan di peta, tombol bisu.
// Browser tanpa speechSynthesis (WebView lama) tetap jalan: arahan tampil sebagai teks.

test.describe('tablet pemandu arah', () => {
  test('kartu arahan + bisu tanpa speechSynthesis', async ({ page, request }) => {
    test.setTimeout(300_000)
    await request.post('/api/auth/login', { data: { username: 'dispatcher', password: PASSWORD } })
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript(() => {
      // biome-ignore lint/suspicious/noExplicitAny: hapus API untuk tes fallback
      delete (window as any).speechSynthesis
    })
    try {
      // DT-201 (F2): "Cari pengganti" di fleet-setting.spec mengambil truk dari luar F2, saran SCN-05 memindah DT-208/209
      await startTabletShift(page, 'DT-201')
      await waitTabletMain(page, 'Shift selesai')
      const state = await tabletState(page)
      expect(state.fleet?.haulSteps?.length ?? 0, 'langkah rute haul').toBeGreaterThan(0)
      expect(state.fleet?.haulSteps.at(-1).kind).toBe('arrive')
      expect(state.fleet?.retSteps.at(-1).kind).toBe('arrive')
      expect(state.fleet?.haulEdges, 'ruas mentah tidak dikirim').toBeUndefined()

      // sebelum Mulai kerja unit ditahan diam dan panel kanan berisi kartu Arahan penugasan: arahan baru tampil sesudahnya
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.getByRole('button', { name: 'Mulai kerja', exact: true }).click()

      // arahan di panel kanan (bukan di atas peta), panel tetap muat tanpa gulir di 1280x800
      const panel = page.getByRole('complementary')
      const card = panel.getByRole('status', { name: 'Arahan' })
      await expect(card).toBeVisible({ timeout: 20_000 })
      await expect(card).toContainText(
        /Belok kiri|Belok kanan|Ambil kiri|Ambil kanan|Lurus|Putar balik|Tiba di/,
      )
      await expect(card).toContainText(/\d+ m|\d+(,\d+)? km/)
      const fit = await panel.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight }))
      expect(fit.sh, 'panel kanan perlu digulir').toBeLessThanOrEqual(fit.ch)
      await expect(panel.getByRole('button', { name: /^Shift selesai/ })).toBeInViewport()
      await expect(panel.getByRole('region', { name: 'Penugasan aktif' })).toBeInViewport()
      await expect(page.getByRole('button', { name: /Ikut arah|Utara di atas/ })).toBeVisible()
      await page.screenshot({ path: 'output/e2e/tablet-guidance/card-1280.png' })

      const mute = card.getByRole('button', { name: 'Suara arahan' })
      await expect(mute).toHaveAttribute('aria-pressed', 'true')
      await mute.click()
      await expect(mute).toHaveAttribute('aria-pressed', 'false')
      expect(await page.evaluate(() => localStorage.getItem('fms.tablet.voice'))).toBe('off')
      await mute.click()
      await expect(mute).toHaveAttribute('aria-pressed', 'true')

      // muat ulang dengan sesi tetap: suara terkunci sampai tap pertama, lalu pengumuman yang jatuh tempo menyusul
      // (tanpa speechSynthesis pengumuman = nada + pemberitahuan "Suara arahan tidak tersedia")
      const notice = page.getByText('Suara arahan tidak tersedia di perangkat ini.', { exact: false })
      await page.reload()
      await expect(card).toBeVisible({ timeout: 20_000 })
      await page.waitForTimeout(3_000)
      await expect(notice).toHaveCount(0)
      await page.getByText('DT-201', { exact: true }).first().click()
      // pengumuman pertama baru jatuh tempo 300 m sebelum manuver; truk bisa masih ratusan meter jauhnya
      // shortcut: tergantung posisi truk live, ganti dengan posisi tetap kalau masih flaky
      // simulator dipercepat supaya truk cepat sampai titik pengumuman
      await request.post(s('/api/demo/speed'), { data: { speed: 10 } })
      await expect(notice).toBeVisible({ timeout: 90_000 })
      await request.post(s('/api/demo/speed'), { data: { speed: 1 } })

      // tangkapan layar tema malam dan siang, tablet 1280 dan HP 393
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.screenshot({ path: 'output/e2e/tablet-guidance/card-1280-a.png' })
      await dismissBanners(page)
      await page.getByRole('button', { name: 'Menu' }).click()
      await page.getByRole('button', { name: /Tema (siang|malam)/ }).click()
      await page.getByRole('button', { name: 'Tutup' }).click()
      await page.screenshot({ path: 'output/e2e/tablet-guidance/card-1280-b.png' })
      await page.setViewportSize({ width: 393, height: 852 })
      await expect(card).toBeVisible()
      await page.screenshot({ path: 'output/e2e/tablet-guidance/card-393-b.png' })
      await dismissBanners(page)
      await page.getByRole('button', { name: 'Menu' }).click()
      await page.getByRole('button', { name: /Tema (siang|malam)/ }).click()
      await page.getByRole('button', { name: 'Tutup' }).click()
      await page.screenshot({ path: 'output/e2e/tablet-guidance/card-393-a.png' })
      expect(errors).toEqual([])
    } finally {
      await request.post(s('/api/demo/speed'), { data: { speed: 1 } })
      await releaseTablet(page)
    }
  })
})
