import { expect, test } from '@playwright/test'
import { alongRoute } from '../packages/domain/src/along'
import { LocalProjection, SITE_ORIGIN } from '../packages/domain/src/geo'
import { purgeE2eRoads } from './db'
import { BASE_URL, PASSWORD, s } from './helpers'
import { releaseTablet, startTabletShift, tabletState, waitTabletMain } from './tablet-helpers'

// Toast rambu di tablet: rambu baru 120 m di depan unit pada rutenya muncul sebagai toast.
// Lewat web saja (refetch jalan saat site_changed road); worker/simulator lama di stack bersama tidak berpengaruh.

const proj = new LocalProjection(SITE_ORIGIN)

/** Titik di garis rute pada jarak `m` dari awal. */
function pointAlong(coords: [number, number][], m: number): [number, number] {
  let acc = 0
  for (let i = 1; i < coords.length; i++) {
    const a = proj.toXY(...(coords[i - 1] as [number, number]))
    const b = proj.toXY(...(coords[i] as [number, number]))
    const l = Math.hypot(b.x - a.x, b.y - a.y)
    if (acc + l >= m) {
      const t = (m - acc) / l
      return proj.toLonLat(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)
    }
    acc += l
  }
  return coords[coords.length - 1] as [number, number]
}

test.describe('tablet rambu', () => {
  test.afterAll(purgeE2eRoads)

  test('toast rambu di depan rute', async ({ page, playwright }) => {
    test.setTimeout(180_000)
    const dispatcher = await playwright.request.newContext({ baseURL: BASE_URL })
    try {
      expect(
        (
          await dispatcher.post('/api/auth/login', { data: { username: 'dispatcher', password: PASSWORD } })
        ).ok(),
      ).toBeTruthy()
      // DT-102: tidak dipakai spec lain. DT-103 disuruh ke Workshop oleh assignment.spec, jadi bisa masih di luar rutenya
      await startTabletShift(page, 'DT-102')
      await waitTabletMain(page, 'Shift selesai')
      const state = await tabletState(page)
      const route = (state.orderRoute?.geom ?? (state.live?.ld ? state.fleet?.haul : state.fleet?.ret)) as {
        coordinates: [number, number][]
      }
      expect(route, 'DT-102 tanpa rute').toBeTruthy()
      const at = alongRoute(route.coordinates, state.live.lon, state.live.lat)
      expect(at?.offM ?? 999, 'DT-102 jauh dari rutenya, tes butuh unit di rute').toBeLessThan(100)
      const [lon, lat] = pointAlong(route.coordinates, (at?.atM ?? 0) + 120)
      const created = await dispatcher.post(s('/api/site/road-signs'), {
        data: { signType: 'sharp_curve', label: 'E2E tikungan', direction: 'both', lon, lat },
      })
      expect(created.status(), await created.text()).toBe(201)
      await expect(page.getByText(/Rambu \d+ m: Tikungan tajam/).first()).toBeVisible({ timeout: 15_000 })
      await page.screenshot({ path: 'output/e2e/tablet-signs/toast-1280.png' })
    } finally {
      await releaseTablet(page)
      await dispatcher.dispose()
    }
  })
})
