import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { type APIRequestContext, expect, test } from '@playwright/test'
import { E2E_FLEET_PREFIX, purgeE2eFleets } from './db'
import { login, PASSWORD, pickOption, s } from './helpers'

// Setting fleet + Cari pengganti + Demo reset (docs/superpowers/specs/2026-11-07-setting-fleet-design.md).
type SeedFleet = {
  id: string
  material: string
  load_geofence: string
  dump_geofence: string
  active: boolean
  calibration: { haul_km: number }
}
const SEED = (
  JSON.parse(readFileSync(resolve(import.meta.dirname, '../data/master/fleets.json'), 'utf8')) as {
    fleets: SeedFleet[]
  }
).fleets

type Board = {
  trucks: { id: string; fleetId: string | null }[]
  orders: { id: number; unitId: string; kind: string; fleetId: string | null; status: string }[]
  suggestions: { unitIds: string[]; expected: { gain_per_hour: number } }[]
}
type Setting = {
  fleets: {
    id: string
    name: string
    isActive: boolean
    materialCode: string
    loadGeofenceId: string | null
    dumpGeofenceId: string | null
    haulKm: number | null
    truckIds: string[]
  }[]
}

const data = async <T>(req: APIRequestContext, url: string): Promise<T> =>
  (await (await req.get(url)).json()).data as T
const board = (req: APIRequestContext) => data<Board>(req, s('/api/dispatch/board'))
const setting = (req: APIRequestContext) => data<Setting>(req, s('/api/fleets/setting'))
const SHOTS = 'output/screenshots'

test.describe
  .serial('Setting fleet dan Cari pengganti', () => {
    test.use({ viewport: { width: 1280, height: 800 } })

    // tiap tes mulai dari demo reset, jadi satu tes bisa dijalankan sendiri (--grep)
    test.beforeEach(async ({ request }) => {
      await request.post('/api/auth/login', { data: { username: 'dispatcher', password: PASSWORD } })
      await request.post(s('/api/demo/speed'), { data: { paused: false, speed: 1 } })
      await request.post(s('/api/demo/reset'))
    })

    test.afterAll(async ({ request }) => {
      try {
        await request.post('/api/auth/login', { data: { username: 'dispatcher', password: PASSWORD } })
        await request.post(s('/api/demo/reset'))
      } finally {
        await purgeE2eFleets()
      }
    })

    test('buat fleet baru', async ({ page }) => {
      test.setTimeout(150_000)
      await login(page, 'dispatcher')
      await page.goto('/dispatch?tab=setting')
      await expect(page.getByRole('button', { name: 'Ubah Fleet EX-01' })).toBeVisible({ timeout: 30_000 })
      await page.screenshot({ path: `${SHOTS}/e2e-fleet-setting.png`, fullPage: true })

      await page.getByRole('button', { name: 'Fleet baru' }).first().click()
      const fleetName = `${E2E_FLEET_PREFIX}${Date.now()}`
      await page.getByLabel('Nama fleet').fill(fleetName)
      await page.getByRole('radio', { name: 'Area Front EX-05' }).check()
      await expect(page.getByText('Front loading di Area Front EX-05.', { exact: false })).toBeVisible()
      await expect(page.getByRole('radio', { name: 'Area Front EX-02' })).toBeDisabled()
      await pickOption(page.getByRole('combobox', { name: 'Material' }), 'Batubara')
      await page.getByRole('radio', { name: 'Area Disposal ROM' }).check()
      const dialog = page.getByRole('dialog')
      await expect(dialog.locator('canvas.maplibregl-canvas')).toBeVisible({ timeout: 20_000 })
      await expect(dialog.getByText('3,59 km')).toBeVisible({ timeout: 20_000 })
      await page.getByRole('button', { name: 'Tambah DT-305' }).click()
      await page.getByRole('button', { name: 'Tambah DT-306' }).click()
      await expect(dialog.getByText('Fuel ratio perkiraan')).toBeVisible({ timeout: 20_000 })
      await page.waitForTimeout(800)
      await page.screenshot({ path: `${SHOTS}/e2e-fleet-editor.png` })

      const [res] = await Promise.all([
        page.waitForResponse((r) => r.url().endsWith('/api/fleets') && r.request().method() === 'POST'),
        page.getByRole('button', { name: 'Simpan', exact: true }).click(),
      ])
      expect(res.status()).toBe(201)
      const fleetId = ((await res.json()) as { data: { id: string } }).data.id
      expect(fleetId).toMatch(/^F\d+$/)

      await page.getByRole('tab', { name: 'Papan' }).click()
      await expect(page.getByRole('region', { name: fleetName })).toBeVisible({ timeout: 30_000 })
      await expect
        .poll(
          async () => {
            const b = await board(page.request)
            return ['DT-305', 'DT-306'].every((u) =>
              b.orders.some(
                (o) =>
                  o.unitId === u &&
                  o.kind === 'assign_fleet' &&
                  o.fleetId === fleetId &&
                  (o.status === 'acknowledged' || o.status === 'in_progress'),
              ),
            )
          },
          { timeout: 60_000 },
        )
        .toBe(true)
    })

    test('cari pengganti DT-204', async ({ page }) => {
      test.setTimeout(240_000)
      await login(page, 'dispatcher')
      await page.request.post(s('/api/demo/scenarios/SCN-01/run'))
      await expect
        .poll(
          async () => {
            const b = await data<{ items: { unitId: string; status: string }[] }>(
              page.request,
              s('/api/breakdowns'),
            )
            return b.items.some((x) => x.unitId === 'DT-204' && x.status !== 'resolved')
          },
          { timeout: 120_000 },
        )
        .toBe(true)
      await page.goto('/maintenance')
      const card = page.locator('article', { hasText: 'DT-204' }).first()
      await card.getByRole('button', { name: 'Cari pengganti' }).click()
      const panel = page.getByRole('dialog')
      await expect(panel.getByText('masih cukup truk tanpa DT-204, MF 1,20')).toBeVisible({ timeout: 20_000 })
      const others = panel.getByRole('region', { name: 'Dari fleet lain' })
      const first = others.getByRole('button', { name: /^Tugaskan DT-/ }).first()
      await expect(first).toBeVisible()
      await panel.getByText(/Tidak bisa dipakai/).click()
      await expect(panel.getByText('DT-305', { exact: true })).toBeVisible()
      await page.screenshot({ path: `${SHOTS}/e2e-fleet-replacement.png` })

      const replacement = ((await first.getAttribute('aria-label')) ?? '').replace('Tugaskan ', '')
      await first.click()
      await page.getByRole('dialog').last().getByRole('button', { name: 'Tugaskan', exact: true }).click()
      await expect(panel.getByText(/sudah diganti/)).toBeVisible({ timeout: 15_000 })
      const b = await board(page.request)
      expect(b.trucks.find((t) => t.id === 'DT-204')?.fleetId).toBeNull()
      expect(
        b.orders.some((o) => o.unitId === replacement && o.kind === 'assign_fleet' && o.fleetId === 'F2'),
      ).toBe(true)
      await page.keyboard.press('Escape')
      await expect(card.getByText(`Diganti ${replacement}`)).toBeVisible({ timeout: 15_000 })
    })

    test('reset demo mengembalikan fleet bawaan', async ({ page }) => {
      await login(page, 'dispatcher')
      const created = await page.request.post(s('/api/fleets'), {
        data: {
          name: `${E2E_FLEET_PREFIX}${Date.now()}`,
          loadGeofenceId: 'GF-LZ-05',
          materialCode: 'COAL',
          dumpGeofenceId: 'GF-DZ-ROM',
          truckIds: ['DT-305', 'DT-306'],
        },
      })
      expect(created.status()).toBe(201)
      const fleetId = ((await created.json()) as { data: { id: string } }).data.id
      expect((await setting(page.request)).fleets.find((f) => f.id === fleetId)?.isActive).toBe(true)
      await page.request.post(s('/api/demo/reset'))
      const after = await setting(page.request)
      expect(after.fleets.find((f) => f.id === fleetId)?.isActive).toBe(false)
      for (const want of SEED) {
        const f = after.fleets.find((x) => x.id === want.id)
        expect(f, want.id).toBeDefined()
        expect(f?.materialCode).toBe(want.material)
        expect(f?.loadGeofenceId).toBe(want.load_geofence)
        expect(f?.dumpGeofenceId).toBe(want.dump_geofence)
        expect(f?.isActive).toBe(want.active)
        expect(f?.haulKm).toBeCloseTo(want.calibration.haul_km, 2)
      }
      expect(after.fleets.find((f) => f.id === 'F2')?.truckIds).toContain('DT-204')
      const b = await board(page.request)
      expect(b.trucks.find((t) => t.id === 'DT-305')?.fleetId).toBeNull()
      expect(b.trucks.find((t) => t.id === 'DT-306')?.fleetId).toBeNull()
    })

    test('skenario demo tetap jalan', async ({ page }) => {
      test.setTimeout(240_000)
      await login(page, 'dispatcher')
      const req = page.request
      expect((await req.post(s('/api/demo/scenarios/SCN-06/run'))).status()).toBe(200)
      expect((await setting(req)).fleets.find((f) => f.id === 'F5')?.isActive).toBe(true)
      const b6 = await board(req)
      for (const u of ['DT-305', 'DT-306'])
        expect(b6.orders.some((o) => o.unitId === u && o.kind === 'assign_fleet' && o.fleetId === 'F5')).toBe(
          true,
        )
      await req.post(s('/api/demo/reset'))

      expect((await req.post(s('/api/demo/scenarios/SCN-05/run'))).status()).toBe(200)
      await expect
        .poll(
          async () => {
            const s = (await board(req)).suggestions.find(
              (x) => [...x.unitIds].sort().join(',') === 'DT-208,DT-209',
            )
            return s ? Math.abs(s.expected.gain_per_hour - 99) <= 2 : false
          },
          { timeout: 120_000 },
        )
        .toBe(true)

      expect((await req.post(s('/api/demo/scenarios/SCN-09/run'))).status()).toBe(200)
      const gf = await data<{ features: { properties: { id: string; isActive: boolean } }[] }>(
        req,
        s('/api/site/geofences'),
      )
      expect(gf.features.find((f) => f.properties.id === 'GF-RZ-BLAST')?.properties.isActive).toBe(true)
      await req.post(s('/api/demo/reset'))
    })
  })
