import { type APIRequestContext, expect, type Locator, test } from '@playwright/test'
import { BASE_URL, INDONESIAN, login, PASSWORD } from './helpers'

// Unit breakdown di MF + Cari pengganti excavator (docs/superpowers/specs/2026-11-08-breakdown-replacement-design.md).
type Setting = { fleets: { id: string; loaderUnitId: string; isActive: boolean }[] }
type Breakdowns = { items: { id: number; unitId: string; status: string }[] }

const data = async <T>(req: APIRequestContext, url: string): Promise<T> =>
  (await (await req.get(url)).json()).data as T
const SHOTS = 'output/screenshots'

/** Breakdown lewat API dispatcher, tunggu worker menjadikan status unit Breakdown (kandidat bisa dihitung). */
async function breakdown(req: APIRequestContext, unitId: string): Promise<number> {
  const res = await req.post('/api/breakdowns', { data: { unitId, categoryCode: 'B03' } })
  expect(res.status(), await res.text()).toBe(201)
  const id = ((await res.json()) as { data: { id: number } }).data.id
  return id
}

test.describe
  .serial('Unit breakdown dan Cari pengganti excavator', () => {
    test.use({ viewport: { width: 1280, height: 800 } })

    // tiap tes mulai dari demo reset, jadi satu tes bisa dijalankan sendiri (--grep)
    test.beforeEach(async ({ request }) => {
      await request.post('/api/auth/login', { data: { username: 'dispatcher', password: PASSWORD } })
      await request.post('/api/demo/speed', { data: { paused: false, speed: 1 } })
      await request.post('/api/demo/reset')
    })

    test.afterAll(async ({ request }) => {
      await request.post('/api/auth/login', { data: { username: 'dispatcher', password: PASSWORD } })
      await request.post('/api/demo/reset')
    })

    test('truk breakdown: penanda di papan Dispatch, MF tanpa truk itu', async ({ page }) => {
      test.setTimeout(120_000)
      await login(page, 'dispatcher')
      await breakdown(page.request, 'DT-204')
      await page.goto('/dispatch')
      const col = page.getByRole('region', { name: 'Fleet EX-02' })
      const card = col.locator('article', { hasText: 'DT-204' })
      await expect(card.getByText('di luar MF')).toBeVisible({ timeout: 30_000 })
      await expect(card.getByRole('button', { name: 'Cari pengganti' })).toBeVisible()
      await expect(col.getByText('MF tanpa DT-204 (breakdown)')).toBeVisible()
      // 8 dari 9 truk dihitung: 8 x 2,8 / 18,7
      await expect(col.getByText('MF 1,20', { exact: true })).toBeVisible()
      await page.screenshot({ path: `${SHOTS}/e2e-breakdown-marker.png` })
    })

    test('excavator breakdown: cari pengganti EX-05 lalu kembalikan EX-02', async ({ page }) => {
      test.setTimeout(180_000)
      await login(page, 'dispatcher')
      const req = page.request
      const bd = await breakdown(req, 'EX-02')
      await page.goto('/dispatch')
      const col = page.getByRole('region', { name: 'Fleet EX-02' })
      await expect(col.getByText('EX-02 breakdown, fleet berhenti muat.')).toBeVisible({ timeout: 30_000 })
      await expect(col.getByText('Alat muat breakdown')).toBeVisible()
      await expect(col.getByText('MF 0,00', { exact: true })).toBeVisible()
      await col.getByRole('button', { name: 'Cari pengganti' }).click()

      const panel = page.getByRole('dialog')
      await expect(panel.getByText(/berhenti muat selama EX-02 breakdown/)).toBeVisible({ timeout: 20_000 })
      const idle = panel.getByRole('region', { name: 'Excavator bebas' })
      await expect(idle.getByRole('button', { name: 'Tugaskan EX-05' })).toBeVisible()
      const others = panel.getByRole('region', { name: 'Dari fleet lain' })
      await expect(others.getByRole('button', { name: 'Tugaskan EX-04' })).toBeVisible()
      await expect(others.getByText(/Fleet EX-04 berhenti, 4 truk jadi tanpa fleet/)).toBeVisible()
      await panel.getByText(/Tidak bisa dipakai/).click()
      await expect(panel.getByText('EX-01', { exact: true })).toBeVisible()
      await page.screenshot({ path: `${SHOTS}/e2e-loader-replacement.png` })

      await idle.getByRole('button', { name: 'Tugaskan EX-05' }).click()
      await page.getByRole('dialog').last().getByRole('button', { name: 'Tugaskan', exact: true }).click()
      await expect(panel.getByText(/sudah diganti EX-05/)).toBeVisible({ timeout: 15_000 })
      expect(
        (await data<Setting>(req, '/api/fleets/setting')).fleets.find((f) => f.id === 'F2')?.loaderUnitId,
      ).toBe('EX-05')
      await page.keyboard.press('Escape')
      // simulator menjalankan EX-05 sebagai alat muat F2: kolom berjudul EX-05 tanpa tanda breakdown. Status
      // Operasi tidak ditunggu: di 30 menit pertama shift semua unit masih Standby S04 (ganti shift & P2H).
      const col2 = page.getByRole('region', { name: 'Fleet EX-02' })
      await expect(col2.getByRole('heading', { name: /EX-05/ })).toBeVisible({ timeout: 30_000 })
      await expect(col2.locator('header').getByText(/^(Operasi|Standby)$/)).toBeVisible({ timeout: 60_000 })
      await expect(col2.getByText('fleet berhenti muat')).toBeHidden()

      // perbaikan selesai, lalu Kembalikan dari kartu breakdown
      const done = await req.patch(`/api/breakdowns/${bd}`, { data: { action: 'resolve' } })
      expect(done.status(), await done.text()).toBe(200)
      await expect
        .poll(
          async () => (await data<Breakdowns>(req, '/api/breakdowns')).items.find((b) => b.id === bd)?.status,
          { timeout: 30_000 },
        )
        .toBe('resolved')
      await page.goto('/maintenance')
      const card = page.locator('article', { hasText: 'Diganti EX-05' }).first()
      await card.getByRole('button', { name: 'Kembalikan EX-02 ke Fleet EX-02' }).click()
      await expect
        .poll(
          async () =>
            (await data<Setting>(req, '/api/fleets/setting')).fleets.find((f) => f.id === 'F2')?.loaderUnitId,
          { timeout: 15_000 },
        )
        .toBe('EX-02')
      await expect(card.getByRole('button', { name: /Kembalikan/ })).toBeHidden({ timeout: 15_000 })
    })

    test('EN: penanda breakdown, panel pengganti excavator, tombol Kembalikan', async ({ page }) => {
      test.setTimeout(180_000)
      await page.context().addCookies([{ name: 'fms_lang', value: 'en', url: BASE_URL }])
      await login(page, 'dispatcher')
      const req = page.request
      // kata yang tidak masuk INDONESIAN umum tapi muncul di layar ini kalau terjemahan hilang
      const ID_WORDS =
        /\b(luar|tanpa|muat|bebas|Kembalikan|berhenti|pengganti|Tugaskan|dipakai|sedang|bisa)\b/
      const noIndonesian = async (loc: Locator, where: string) => {
        // biome-ignore lint/performance/useDomNodeTextContent: butuh teks yang benar-benar tampil, per baris
        const lines = (await loc.innerText())
          .split('\n')
          .map((l) => l.replace(/\bArea (Muat|Dumping) \S+/g, ''))
        expect(
          lines.filter((l) => INDONESIAN.test(l) || ID_WORDS.test(l)),
          where,
        ).toEqual([])
      }

      await breakdown(req, 'DT-101')
      const bd = await breakdown(req, 'EX-02')
      await page.goto('/dispatch')
      const truck = page.locator('article', { hasText: 'DT-101' })
      await expect(truck.getByText('not in MF')).toBeVisible({ timeout: 30_000 })
      await expect(truck.getByRole('button', { name: 'Find replacement' })).toBeVisible()
      await expect(page.getByText('MF without DT-101 (breakdown)')).toBeVisible()
      const col = page.getByRole('region', { name: 'Fleet EX-02' })
      await expect(col.getByText('EX-02 is broken down, the fleet stopped loading.')).toBeVisible()
      await expect(col.getByText('Loader breakdown')).toBeVisible()
      await noIndonesian(col.locator('header'), 'kolom Fleet EX-02')
      await noIndonesian(truck, 'kartu DT-101')
      await page.screenshot({ path: `${SHOTS}/e2e-breakdown-marker-en.png` })

      await col.getByRole('button', { name: 'Find replacement' }).click()
      const panel = page.getByRole('dialog')
      await expect(panel.getByText(/stops loading while EX-02 is broken down/)).toBeVisible({
        timeout: 20_000,
      })
      const idle = panel.getByRole('region', { name: 'Free excavators' })
      await expect(idle.getByRole('button', { name: 'Assign EX-05' })).toBeVisible()
      await expect(panel.getByRole('region', { name: 'From other fleets' })).toBeVisible()
      await panel.getByText(/^Cannot be used \(\d+\)$/).click()
      await expect(panel.getByText('EX-01', { exact: true })).toBeVisible()
      await noIndonesian(panel, 'panel pengganti')
      await page.screenshot({ path: `${SHOTS}/e2e-loader-replacement-en.png` })

      // tugaskan EX-05, selesaikan perbaikan, lalu tombol Kembalikan di papan Breakdown
      const assigned = await req.post('/api/dispatch/replace', {
        data: { brokenUnitId: 'EX-02', replacementUnitId: 'EX-05' },
      })
      expect(assigned.ok(), await assigned.text()).toBeTruthy()
      const done = await req.patch(`/api/breakdowns/${bd}`, { data: { action: 'resolve' } })
      expect(done.status(), await done.text()).toBe(200)
      await page.goto('/maintenance')
      const card = page.locator('article', { hasText: 'EX-05' }).filter({ hasText: 'EX-02' }).first()
      const back = card.getByRole('button', { name: 'Return EX-02 to Fleet EX-02' })
      await expect(back).toBeVisible({ timeout: 30_000 })
      await noIndonesian(card, 'kartu breakdown')
      await page.screenshot({ path: `${SHOTS}/e2e-breakdown-return-en.png` })
    })
  })
