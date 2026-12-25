import { expect, type Page, test } from '@playwright/test'
import { BASE_URL, PASSWORD, s } from './helpers'
import { releaseTablet, startTabletShift, tabletState, waitLive, waitTabletMain } from './tablet-helpers'

// Feedback meeting 8 Nov (docs/14 T-1..T-7): tombol merah Laporan Event (Breakdown tanpa kategori + Standby/Delay/
// Idle dengan kotak cari, urut disematkan lalu paling sering dipakai), penanda Bermuatan/Kosong, dan setelah
// breakdown selesai tablet keluar ke layar "Perbaikan selesai" lalu login + P2H lagi.
// Screenshot ke output/e2e/event-report/<unit>-<langkah>-<lebar>.png.
const VIEWPORTS = [
  { name: '1280', width: 1280, height: 800, unit: 'DT-104' },
  { name: '393', width: 393, height: 852, unit: 'DT-105' },
]

const shot = (page: Page, unit: string, step: string, vp: string) =>
  page.screenshot({ path: `output/e2e/event-report/${unit}-${step}-${vp}.png` })

async function noHorizontalOverflow(page: Page) {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }))
  expect(o.sw, `scrollWidth ${o.sw} > innerWidth ${o.iw}`).toBeLessThanOrEqual(o.iw)
}

for (const vp of VIEWPORTS) {
  test.describe(`laporan event ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } })

    test(`${vp.unit}: muatan, cari alasan, breakdown, logout setelah perbaikan (${vp.name})`, async ({
      page,
      playwright,
    }) => {
      test.setTimeout(240_000)
      const unit = vp.unit
      const dispatcher = await playwright.request.newContext({ baseURL: BASE_URL })
      try {
        expect(
          (
            await dispatcher.post('/api/auth/login', { data: { username: 'dispatcher', password: PASSWORD } })
          ).ok(),
        ).toBeTruthy()
        await startTabletShift(page, unit)
        await waitTabletMain(page, 'Shift selesai')
        await waitLive(page, 'standby', 'S06')
        await page.getByRole('button', { name: 'Mulai kerja', exact: true }).click()
        await waitLive(page, 'operating')

        // penanda muatan: blok bertulisan, bukan warna saja
        const load = page.getByRole('status').filter({ hasText: /^(Bermuatan|Kosong)$/ })
        await expect(load).toBeVisible()
        await noHorizontalOverflow(page)
        await shot(page, unit, '1-utama', vp.name)

        // tombol merah Laporan Event membuka satu lembar: Breakdown + Standby/Delay/Idle
        await page.getByRole('button', { name: /^Laporan Event/ }).click()
        const sheet = page.getByRole('dialog', { name: 'Laporan Event' })
        // Lapor breakdown sebaris dengan Lanjut operasi: kelihatan tanpa gulir (feedback 14 Nov)
        await expect(sheet.getByRole('button', { name: 'Lapor breakdown' })).toBeInViewport()
        await expect(sheet.getByRole('button', { name: /Standby due to Ready/ })).toBeVisible()
        // S01 Hujan disematkan: tombol pertama di bagian Standby
        await expect(sheet.getByRole('button', { name: /Hujan/ }).first()).toContainText('Disematkan')
        await noHorizontalOverflow(page)
        await shot(page, unit, '2-lembar', vp.name)

        await sheet.getByRole('searchbox', { name: 'Cari masalah' }).fill('licin')
        await expect(sheet.getByText(/\d+ alasan cocok/)).toBeVisible()
        await expect(sheet.getByRole('button', { name: /Jalan licin/ })).toBeVisible()
        await shot(page, unit, '3-cari', vp.name)
        await sheet.getByRole('searchbox', { name: 'Cari masalah' }).fill('zzz')
        await expect(sheet.getByText(/Tidak ada yang cocok/)).toBeVisible()
        await sheet.getByRole('button', { name: 'Hapus pencarian' }).click()

        await sheet.getByRole('button', { name: /^S12/ }).click()
        await waitLive(page, 'standby', 'S12')

        // breakdown tanpa kategori: tulis kerusakannya saja, tersimpan sebagai B09
        await page.getByRole('button', { name: /^Laporan Event/ }).click()
        await sheet.getByRole('button', { name: 'Lapor breakdown' }).click()
        const bdSheet = page.getByRole('dialog', { name: 'Lapor breakdown' })
        const send = bdSheet.getByRole('button', { name: 'Kirim laporan breakdown' })
        await expect(send).toBeDisabled()
        await bdSheet.getByPlaceholder(/ban kanan belakang/).fill('Tes e2e: rem bunyi')
        await send.click()
        await expect(page.getByRole('dialog', { name: 'Status breakdown' })).toBeVisible({ timeout: 45_000 })
        await shot(page, unit, '4-breakdown', vp.name)
        const bd = (await tabletState(page)).breakdown
        expect(bd).toMatchObject({ categoryName: 'Lainnya', description: 'Tes e2e: rem bunyi' })

        // perbaikan selesai dari control room: tablet langsung logout ke layar login (tanpa layar perantara)
        expect(
          (await dispatcher.patch(s(`/api/breakdowns/${bd.id}`), { data: { action: 'resolve' } })).ok(),
        ).toBeTruthy()
        await expect(page.getByText('Siapa yang mengoperasikan unit ini?')).toBeVisible({ timeout: 30_000 })
        await expect(page.getByText(`Perbaikan ${unit} selesai. Silakan login lagi.`)).toBeVisible()
        await noHorizontalOverflow(page)
        await shot(page, unit, '5-selesai', vp.name)
        expect((await page.context().request.get(s('/api/tablet/state'))).status()).toBe(401)
      } finally {
        await releaseTablet(page)
        await dispatcher.dispose()
      }
    })
  })
}
