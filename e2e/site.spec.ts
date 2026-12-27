import { expect, test } from '@playwright/test'
import { purgeE2eRoads, purgeRoadPoints } from './db'
import { login, pickOption, s } from './helpers'

// Site Editor: View (baca saja) dan Editor view (kunci site_editor).

// sorotan berdenyut membuat peta tidak pernah 'idle'; kurangi gerak = sorotan statis, helper bisa tunggu idle
test.use({ reducedMotion: 'reduce' })

type MapLike = {
  project: (p: [number, number]) => { x: number; y: number }
  querySourceFeatures: (
    s: string,
  ) => { geometry: { coordinates: [number, number] }; properties: { role?: string } }[]
}

/** Dialog konfirmasi aplikasi (pengganti window.confirm): cek judul, klik tombol konfirmasi, tunggu tertutup. */
/** Grup geofence default tertutup: cari lewat kotak cari (grup terbuka sendiri), lalu klik barisnya. */
async function pickGeofence(page: import('@playwright/test').Page, name: string) {
  await page.getByLabel('Cari geofence').fill(name)
  await page
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .first()
    .click()
}

async function confirmDialog(page: import('@playwright/test').Page, title: string | RegExp, button: string) {
  const dialog = page.getByRole('alertdialog', { name: title })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Tindakan ini tidak bisa dibatalkan.')
  await dialog.getByRole('button', { name: button, exact: true }).click()
  await expect(dialog).toBeHidden({ timeout: 15_000 })
}

test('dispatcher: /site mode lihat, tombol ke editor', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/site')
  await expect(page.getByRole('heading', { name: 'Site Editor' })).toBeVisible()
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Gambar polygon' })).toHaveCount(0)
  // sakelar aktif geofence tidak ada; grup lapisan peta cuma STA, Rambu, dan Desain pit (jejak khusus editor)
  await expect(page.getByRole('switch', { name: /^(Aktifkan|Nonaktifkan) / })).toHaveCount(0)
  // tampilan peta menempel di kiri peta: tersembunyi dulu (strip tegak), dibuka lewat strip itu
  await page.getByRole('button', { name: 'Tampilan peta' }).click()
  const layers = page.getByRole('group', { name: 'Lapisan peta' })
  await expect(layers.getByRole('switch')).toHaveCount(3)
  await expect(layers.getByRole('switch', { name: 'Patok STA' })).toBeChecked()
  await expect(page.getByRole('button', { name: 'Jejak hauler' })).toHaveCount(0)
  // legenda cuma memuat yang tergambar: Waypoint road lama tidak ada lagi
  await expect(page.getByText('Waypoint road')).toHaveCount(0)
  // panel di samping peta, bukan di atasnya: peta mulai di tepi kanan panel
  const panelBox = await page.getByRole('complementary', { name: 'Tampilan peta' }).boundingBox()
  const mapBox = await page.locator('canvas.maplibregl-canvas').boundingBox()
  expect(mapBox?.x ?? 0).toBeGreaterThanOrEqual((panelBox?.x ?? 0) + (panelBox?.width ?? 0) - 1)
  await page.getByRole('button', { name: 'Sembunyikan tampilan peta' }).click()
  await expect(layers).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Tampilan peta' })).toBeVisible()
  // perluas peta: panel kiri + kanan hilang, peta melebar; tombol yang sama mengembalikan
  const before = await page.locator('canvas.maplibregl-canvas').boundingBox()
  await page.getByRole('button', { name: 'Perluas peta' }).click()
  await expect(page.getByRole('tab', { name: 'Geofence' })).toBeHidden()
  await expect
    .poll(async () => (await page.locator('canvas.maplibregl-canvas').boundingBox())?.width ?? 0)
    .toBeGreaterThan((before?.width ?? 0) + 500)
  await page.getByRole('button', { name: 'Tampilkan panel' }).click()
  await expect(page.getByRole('tab', { name: 'Geofence' })).toBeVisible()
  // tab ada di atas kolom kiri, daftar geofence per grup bisa dilipat
  await expect(page.locator('aside').first().getByRole('tab', { name: 'Geofence' })).toBeVisible()
  // grup geofence default tertutup, klik header membuka
  const front = page.getByRole('region', { name: 'Front loading' })
  await expect(page.getByRole('button', { name: /^Area Front EX-01/ })).toBeHidden()
  await front.getByRole('button', { name: /^Front loading/ }).click()
  await pickGeofence(page, 'Area Front EX-01')
  await expect(page.getByRole('heading', { name: 'Area Front EX-01' })).toBeVisible()
  await expect(page.getByLabel('Nama')).toHaveCount(0)
  // mode lihat: Esc dan klik peta tidak membuka editor
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Ubah bentuk' })).toHaveCount(0)
  await page.getByRole('tab', { name: 'Rute' }).click()
  await expect(page.getByRole('button', { name: 'Rute baru' })).toHaveCount(0)

  // pindah ke Editor view: halaman yang sama, tab yang terbuka tetap
  await page
    .getByRole('navigation', { name: 'Tampilan Site Editor' })
    .getByRole('link', { name: 'Editor view' })
    .click()
  await expect(page).toHaveURL(/\/site\/editor$/)
  await expect(page.getByRole('heading', { name: 'Site Editor' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Rute baru' })).toBeVisible()
  await page.getByRole('tab', { name: 'Geofence' }).click()
  await expect(page.getByRole('button', { name: 'Gambar polygon' })).toBeVisible()
})

test('/geofences dialihkan ke /site', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/geofences?x=1')
  await expect(page).toHaveURL(/\/site$/)
})

test('role tanpa site_editor: halaman dialihkan, API ubah ditolak', async ({ page }) => {
  await login(page, 'safety')
  await page.goto('/site/editor')
  await expect(page).not.toHaveURL(/\/site\/editor/)
  const r = await page.request.post(s('/api/site/routes/preview'), {
    data: { from: 'N01', to: 'N02', via: [] },
  })
  expect(r.status()).toBe(403)
  const g = await page.request.post(s('/api/site/geofences'), { data: {} })
  expect(g.status()).toBe(403)
  const d = await page.request.delete(s('/api/site/geofences/GF-LZ-01'))
  expect(d.status()).toBe(403)
  // jalan & STA: baca boleh (peta dasar), ubah ditolak
  expect((await page.request.get(s('/api/site/roads'))).status()).toBe(200)
  expect((await page.request.post(s('/api/site/roads'), { data: {} })).status()).toBe(403)
  expect((await page.request.patch(s('/api/site/roads/E01'), { data: { isActive: false } })).status()).toBe(
    403,
  )
  expect((await page.request.post(s('/api/site/road-points'), { data: {} })).status()).toBe(403)
})

test('Site Editor View: tab Road dan Rambu & STA tanpa tombol ubah', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/site')
  // mode lihat: 4 tab sama lebar (tanpa Peta)
  const tabs = page.getByRole('tablist', { name: 'Jenis editor' }).getByRole('tab')
  await expect(tabs).toHaveCount(4)
  const widths = await tabs.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)))
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1)
  await page.getByRole('tab', { name: 'Jalan', exact: true }).click()
  await expect(page.getByRole('button', { name: /^HR-01/ }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Jalan baru' })).toHaveCount(0)
  await page.getByRole('tab', { name: 'Rambu & STA' }).click()
  await expect(page.getByRole('button', { name: 'Tambah STA' })).toHaveCount(0)
})

test('editor: seret sudut kotak mengubah ukuran polygon (tanpa simpan)', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/site/editor')
  await pickGeofence(page, 'Area Front EX-01')
  await page.getByRole('button', { name: 'Ubah bentuk' }).click()
  const luas = page.getByText(/luas [\d.,]+ ha/)
  await expect(luas).toBeVisible()
  const before = await luas.textContent()
  // tunggu animasi zoom ke geofence selesai (peta diam) sampai sudut kotak tergambar
  const cornerAt = () =>
    page.evaluate(
      () =>
        new Promise<{ x: number; y: number } | null>((done) => {
          const m = (
            window as unknown as {
              __fmsMap: MapLike & { once: (e: string, f: () => void) => void; isMoving: () => boolean }
            }
          ).__fmsMap
          if (!m) return done(null)
          const read = () => {
            const f = m.querySourceFeatures('draft').find((x) => x.properties.role === 'corner')
            done(f ? m.project(f.geometry.coordinates) : null)
          }
          if (m.isMoving()) m.once('idle', read)
          else read()
        }),
    )
  await expect.poll(cornerAt, { timeout: 10_000 }).not.toBeNull()
  const corner = await cornerAt()
  const box = await page.locator('canvas.maplibregl-canvas').boundingBox()
  if (!corner || !box) return
  await page.mouse.move(box.x + corner.x, box.y + corner.y)
  await page.mouse.down()
  await page.mouse.move(box.x + corner.x - 60, box.y + corner.y + 60, { steps: 8 })
  await page.mouse.up()
  await expect(luas).not.toHaveText(before ?? '')
  await page.getByRole('button', { name: 'Batal' }).click()
})

test('Site Editor: grup Destination dan kotak terkunci', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/site/editor')
  const group = page.getByRole('region', { name: 'Kotak antrean' })
  await expect(group).toBeVisible()
  await pickGeofence(page, 'Destination Area Front EX-01')
  await expect(page.getByLabel('Tipe')).toBeDisabled()
  await expect(page.getByText('Area kerja: Area Front EX-01')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Hapus' })).toHaveCount(0)
  await expect(page.getByLabel('Material')).toHaveCount(0)
})

test('Site Editor: area front punya tombol buat ulang, label Dumping point', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/site/editor')
  await pickGeofence(page, 'Area Front EX-01')
  await expect(page.getByRole('button', { name: 'Buat ulang dari jalan masuk' })).toBeVisible()
  await page.getByLabel('Cari geofence').fill('')
  await expect(page.getByRole('region', { name: 'Dumping point' })).toBeVisible()
  // opsi destination tidak ada di pilihan tipe geofence lain
  await page.getByRole('combobox', { name: 'Tipe' }).click()
  await expect(page.getByRole('option').first()).toBeVisible()
  await expect(page.getByRole('option', { name: 'Kotak antrean' })).toHaveCount(0)
  await page.keyboard.press('Escape')
})

test('Site Editor: buat ulang kotak antrian dari jalan masuk (konfirmasi)', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/site/editor')
  await pickGeofence(page, 'Area Front EX-01')
  const res = page.waitForResponse((r) => r.url().endsWith('/api/site/geofences/GF-LZ-01/destination'))
  await page.getByRole('button', { name: 'Buat ulang dari jalan masuk' }).click()
  await confirmDialog(page, 'Buat ulang kotak antrean?', 'Buat ulang')
  expect((await res).status()).toBe(200)
  await expect(page.getByText('GF-DS-LZ-01 dibuat ulang dari jalan masuk')).toBeVisible()
})

const trailCount = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const m = (window as unknown as { __fmsMap?: { querySourceFeatures: (s: string) => unknown[] } }).__fmsMap
    return m?.querySourceFeatures('trail').length ?? 0
  })

test('Site Editor: Jejak 24 jam menampilkan jejak hauler, sakelar off mengosongkan', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/site/editor')
  // 5 tab sama lebar, label tidak terpotong; tab aktif kuning (accent)
  const tabs = page.getByRole('tablist', { name: 'Jenis editor' }).getByRole('tab')
  await expect(tabs).toHaveCount(5)
  const widths = await tabs.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)))
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1)
  expect(await tabs.evaluateAll((els) => els.every((e) => e.scrollWidth <= e.clientWidth))).toBe(true)
  await expect(page.getByRole('tab', { name: 'Geofence' })).toHaveClass(/data-\[state=active\]:bg-accent/)
  await page.getByRole('button', { name: 'Jejak hauler' }).click()
  const jejak = page.getByRole('switch', { name: 'Tampilkan jejak hauler' })
  await expect(jejak).not.toBeChecked()
  await expect(page.getByLabel('Periode jejak')).toHaveCount(0)
  await jejak.click()
  const periode = page.getByRole('combobox', { name: 'Periode jejak' })
  await expect(periode).toHaveText('8 jam')
  await pickOption(periode, '24 jam')
  // permintaan pertama setelah lama diam menghitung ulang jejak, bisa lebih dari 5 detik
  await expect(page.getByText('kuning tipis = jarang dilewati, tebal = sering')).toBeVisible({
    timeout: 20_000,
  })
  await expect.poll(() => trailCount(page)).toBeGreaterThan(0)
  // jejak di bawah nama jalan, patok KM, dan geofence (label tidak tertutup)
  const order = await page.evaluate(() => {
    const ids = (window as unknown as { __fmsMap: { getStyle: () => { layers: { id: string }[] } } }).__fmsMap
      .getStyle()
      .layers.map((l) => l.id)
    return ['trail', 'road-name', 'km-post', 'ed-gf-fill'].map((id) => ids.indexOf(id))
  })
  expect(order[0]).toBeGreaterThanOrEqual(0)
  expect(order[0]).toBeLessThan(Math.min(...order.slice(1)))
  // hover garis jejak: tooltip menyebut unit yang lewat ruas itu
  await page.keyboard.press('Escape')
  const canvas = page.locator('canvas.maplibregl-canvas')
  const box = await canvas.boundingBox()
  const pt = await page.evaluate(() => {
    type F = { geometry: { coordinates: [number, number][] } }
    const m = (
      window as unknown as {
        __fmsMap: {
          queryRenderedFeatures: (g: undefined, o: { layers: string[] }) => F[]
          project: (c: [number, number]) => { x: number; y: number }
          getCanvas: () => { clientWidth: number; clientHeight: number }
        }
      }
    ).__fmsMap
    const { clientWidth: w, clientHeight: h } = m.getCanvas()
    // ruas paling dekat ke tengah peta: jauh dari tombol di tepi
    const pts = m.queryRenderedFeatures(undefined, { layers: ['trail-hit'] }).map((f) => {
      const [a, b] = f.geometry.coordinates
      return m.project([((a?.[0] ?? 0) + (b?.[0] ?? 0)) / 2, ((a?.[1] ?? 0) + (b?.[1] ?? 0)) / 2])
    })
    pts.sort((p, q) => Math.hypot(p.x - w / 2, p.y - h / 2) - Math.hypot(q.x - w / 2, q.y - h / 2))
    return pts[0] ?? null
  })
  expect(pt).not.toBeNull()
  await page.mouse.move((box?.x ?? 0) + (pt?.x ?? 0), (box?.y ?? 0) + (pt?.y ?? 0))
  const tip = page.getByRole('tooltip').filter({ hasText: 'Jejak hauler' })
  await expect(tip).toContainText(/DT-\d+/)
  await expect(tip).toContainText('lintasan')
  await page.mouse.move(box?.x ?? 0, (box?.y ?? 0) + 400)
  await expect(tip).toHaveCount(0)
  // 7 hari: diterima, digambar lebih kasar
  await page.getByRole('button', { name: 'Jejak hauler' }).click()
  await pickOption(periode, '7 hari')
  await expect(page.getByText('Periode panjang digambar lebih kasar supaya cepat dimuat')).toBeVisible()
  await expect.poll(() => trailCount(page), { timeout: 20_000 }).toBeGreaterThan(0)
  await pickOption(periode, '24 jam')
  await pickOption(page.getByRole('combobox', { name: 'Fleet' }), 'Fleet EX-01')
  await expect(page.getByText('kuning tipis = jarang dilewati, tebal = sering')).toBeVisible({
    timeout: 20_000,
  })
  await jejak.click()
  await expect(jejak).not.toBeChecked()
  await expect.poll(() => trailCount(page)).toBe(0)
  // on lagi: periode terakhir (24 jam) diingat
  await jejak.click()
  await expect(periode).toHaveText('24 jam')
  await jejak.click()
  // jendela lain ditolak; /site (mode lihat) tanpa tombol jejak
  expect((await page.request.get(s('/api/site/trail?hours=2'))).status()).toBe(400)
  expect((await page.request.get(s('/api/site/trail?hours=720'))).status()).toBe(400)
  await page.goto('/site')
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Jejak hauler' })).toHaveCount(0)
})

test('Jejak: role tanpa site_editor ditolak API', async ({ page }) => {
  await login(page, 'safety')
  expect((await page.request.get(s('/api/site/trail?hours=1'))).status()).toBe(403)
})

test('Site Editor View: kotak antrian tampil di peta, tanpa tombol', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto('/site')
  await expect(page.getByRole('region', { name: 'Kotak antrean' })).toBeVisible()
  await pickGeofence(page, 'Area Front EX-01')
  await expect(page.getByRole('button', { name: 'Buat ulang dari jalan masuk' })).toHaveCount(0)
  // baca data sumber, bukan tile: querySourceFeatures kosong selama tile belum termuat (flaky)
  await expect
    .poll(() =>
      page.evaluate(() => {
        const m = (
          window as unknown as {
            __fmsMap?: {
              getSource: (
                s: string,
              ) =>
                | { serialize: () => { data?: { features?: { properties: { type?: string } }[] } } }
                | undefined
            }
          }
        ).__fmsMap
        const data = m?.getSource('geofences')?.serialize().data
        return data?.features?.filter((f) => f.properties.type === 'destination').length ?? 0
      }),
    )
    .toBeGreaterThan(0)
})

type StaMap = {
  jumpTo: (o: { center: [number, number]; zoom: number }) => void
  once: (ev: string, fn: () => void) => void
  isStyleLoaded: () => boolean
  loaded: () => boolean
  queryRenderedFeatures: (o: { layers: string[] }) => { properties: { label: string; road?: string } }[]
  getZoom: () => number
}

/** Lompat ke titik + zoom, tunggu peta diam, hitung label STA yang tergambar per layer. */
async function staAt(page: import('@playwright/test').Page, center: [number, number], zoom: number) {
  return page.evaluate(
    async ({ center, zoom }) => {
      const m = (window as unknown as { __fmsMap: StaMap }).__fmsMap
      await new Promise<void>((done) => {
        m.once('idle', () => done())
        m.jumpTo({ center, zoom })
      })
      const labels = (layer: string) =>
        m.queryRenderedFeatures({ layers: [layer] }).map((f) => f.properties.label)
      // label (symbol) dihitung dari penempatan; queryRenderedFeatures layer circle mengabaikan minzoom pecahan
      return {
        s50: labels('sta-50-label'),
        s100: labels('sta-100-label'),
        s500: labels('sta-500-label'),
        zoom: m.getZoom(),
      }
    },
    { center, zoom },
  )
}

test('STA makin rapat saat zoom masuk: 500 m di 15, 100 m di 16, 50 m di 17', async ({ page }) => {
  await login(page, 'dispatcher')
  // data jalan dari API (STA dihitung server)
  const roads = page.waitForResponse((r) => r.url().includes('/api/site/roads') && r.ok())
  await page.goto('/site')
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
  await roads
  await page.waitForFunction(() => Boolean((window as unknown as { __fmsMap?: unknown }).__fmsMap))
  // dekat ROM (titik nol HR-01)
  const rom: [number, number] = [116.8652, -0.6297]
  // data STA masuk source peta sesudah respons API (setData asinkron): ulangi sampai tergambar
  await expect.poll(async () => (await staAt(page, rom, 17)).s100, { timeout: 15_000 }).toContain('STA 0+100')
  const z17 = await staAt(page, rom, 17)
  expect(z17.s50.length).toBeGreaterThan(0)
  const z16 = await staAt(page, rom, 16)
  expect(z16.s50.length).toBe(0)
  expect(z16.s100.length).toBeGreaterThan(0)
  // kelipatan 500 m ada di layer sendiri, tidak dobel di layer 100 m
  expect(z16.s100.every((l) => !/\+(000|500)$/.test(l))).toBe(true)
  const z15 = await staAt(page, rom, 15)
  expect(z15.s50.length + z15.s100.length, `zoom ${z15.zoom}`).toBe(0)
  expect(z15.s500.length, `zoom ${z15.zoom}`).toBeGreaterThan(0)
  // patok KM tetap tampil saat zoom jauh (mulai 13)
  const km13 = await page.evaluate(
    async ({ center }) => {
      const m = (window as unknown as { __fmsMap: StaMap }).__fmsMap
      await new Promise<void>((done) => {
        m.once('idle', () => done())
        m.jumpTo({ center, zoom: 13.2 })
      })
      return m.queryRenderedFeatures({ layers: ['km-post'] }).length
    },
    { center: rom },
  )
  expect(km13).toBeGreaterThan(0)
})

type EdMap = StaMap & {
  project: (p: [number, number]) => { x: number; y: number }
  querySourceFeatures: (s: string) => { properties: Record<string, unknown> }[]
}

/** Lompat ke titik + zoom, tunggu diam, kembali posisi titik itu di layar (px halaman). */
async function screenAt(page: import('@playwright/test').Page, lonlat: [number, number], zoom: number) {
  await page.waitForFunction(() => Boolean((window as unknown as { __fmsMap?: unknown }).__fmsMap))
  const p = await page.evaluate(
    async ({ lonlat, zoom }) => {
      const m = (window as unknown as { __fmsMap: EdMap }).__fmsMap
      await new Promise<void>((done) => {
        m.once('idle', () => done())
        m.jumpTo({ center: lonlat, zoom })
      })
      return m.project(lonlat)
    },
    { lonlat, zoom },
  )
  const box = await page.locator('canvas.maplibregl-canvas').boundingBox()
  if (!box) throw new Error('peta tidak tampil')
  return { x: box.x + p.x, y: box.y + p.y }
}

test('Site Editor: klik garis jalan di peta pindah ke tab Road dan memilih ruas', async ({ page }) => {
  await login(page, 'dispatcher')
  const roads = page.waitForResponse((r) => r.url().includes('/api/site/roads') && r.ok())
  await page.goto('/site/editor')
  await roads
  // tab Rute memakai alat node; dari tab Rambu & STA jalan menang atas geofence
  await page.getByRole('tab', { name: 'Rambu & STA' }).click()
  const p = await screenAt(page, await segmentMid(page, 'E01'), 17)
  await page.mouse.click(p.x, p.y)
  await expect(page.getByRole('tab', { name: 'Jalan', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('aside button[aria-current="true"]')).toHaveCount(1)
})

test('Site Editor: klik item daftar menerbangkan peta ke item itu', async ({ page }) => {
  await login(page, 'dispatcher')
  const roads = page.waitForResponse((r) => r.url().includes('/api/site/roads') && r.ok())
  await page.goto('/site/editor')
  await roads
  await page.waitForFunction(() => Boolean((window as unknown as { __fmsMap?: unknown }).__fmsMap))
  const center = () =>
    page.evaluate(() => {
      const c = (
        window as unknown as { __fmsMap: { getCenter: () => { lng: number; lat: number } } }
      ).__fmsMap.getCenter()
      return [c.lng, c.lat]
    })
  await page.getByRole('tab', { name: 'Rute' }).click()
  const before = await center()
  await page.locator('aside').first().locator('li button').first().click()
  await expect.poll(center).not.toEqual(before)
  // rute terpilih diberi sorotan berdenyut (source `sel`)
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (
            window as unknown as { __fmsMap: { querySourceFeatures: (s: string) => unknown[] } }
          ).__fmsMap.querySourceFeatures('sel').length,
      ),
    )
    .toBeGreaterThan(0)
})

test.describe('Site Editor: jalan custom dan STA', () => {
  test.beforeAll(purgeE2eRoads)
  test.afterAll(purgeE2eRoads)

  test('Jalan: gambar jalan menempel ke simpul', async ({ page }) => {
    await login(page, 'dispatcher')
    const roads = page.waitForResponse((r) => r.url().includes('/api/site/roads') && r.ok())
    await page.goto('/site/editor')
    await roads
    await page.getByRole('tab', { name: 'Jalan', exact: true }).click()
    await page.getByRole('button', { name: 'Jalan baru' }).click()
    // WS (Workshop) lalu dua titik ke selatan, jauh dari jalan lain
    const ws: [number, number] = [116.856384, -0.633127]
    const a = await screenAt(page, ws, 16)
    await page.mouse.click(a.x + 3, a.y)
    await page.mouse.click(a.x + 20, a.y + 80)
    await expect(page.getByText('Enter atau klik dua kali untuk selesai. Esc batal.')).toBeVisible()
    // jumlah titik tampil di bar petunjuk peta dan di panel
    await expect(page.getByText('2 titik', { exact: true }).first()).toBeVisible()
    await page.mouse.dblclick(a.x + 10, a.y + 140)
    // garis yang digambar tetap tampil selama form diisi
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as unknown as { __fmsMap: EdMap }).__fmsMap
            .querySourceFeatures('road-draft')
            .some((f) => f.properties.role === 'line'),
        ),
      )
      .toBe(true)
    await page.getByLabel('Kode jalan').fill('E2E-01')
    await page.getByLabel('Nama jalan').fill('Jalan Uji E2E')
    await page.getByRole('button', { name: 'Simpan' }).click()
    await expect(page.getByText(/E2E-01 disimpan/)).toBeVisible()
    await expect(page.getByRole('button', { name: /^E2E-01/ })).toBeVisible()
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as unknown as { __fmsMap: EdMap }).__fmsMap
            .querySourceFeatures('roads')
            .some((f) => f.properties.road === 'E2E-01' && f.properties.from_node === 'WS'),
        ),
      )
      .toBe(true)
    // panel memilih ruas baru dan peta terbang ke sana: lompat ulang tiap percobaan sampai STA jalan ini tergambar
    await expect
      .poll(async () => {
        await screenAt(page, [116.8563, -0.6339], 17.5)
        return page.evaluate(() =>
          (window as unknown as { __fmsMap: EdMap }).__fmsMap
            .queryRenderedFeatures({ layers: ['sta-50'] })
            .filter((f) => f.properties.road === 'E2E-01')
            .map((f) => f.properties.label),
        )
      })
      .toContain('STA 0+050')
    await page.getByRole('button', { name: 'Hapus jalan' }).click()
    await confirmDialog(page, /^Hapus ruas /, 'Hapus jalan')
    await expect(page.getByRole('button', { name: /^E2E-01/ })).toHaveCount(0, { timeout: 15_000 })
  })

  test('Rambu & STA: tambah STA manual', async ({ page }) => {
    await login(page, 'dispatcher')
    const roads = page.waitForResponse((r) => r.url().includes('/api/site/roads') && r.ok())
    await page.goto('/site/editor')
    await roads
    await page.getByRole('tab', { name: 'Rambu & STA' }).click()
    await page.getByRole('button', { name: 'Tambah STA' }).click()
    // patok KM 1 HR-01
    const p = await screenAt(page, [116.857117, -0.62712], 16)
    await page.mouse.click(p.x + 40, p.y + 5)
    await page.getByLabel('Label STA').fill('STA Uji')
    await page.getByRole('button', { name: 'Simpan' }).click()
    await expect(page.getByText(/STA Uji disimpan/)).toBeVisible()
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as unknown as { __fmsMap: EdMap }).__fmsMap
            .querySourceFeatures('sta')
            .some((f) => f.properties.source === 'manual' && f.properties.label === 'STA Uji'),
        ),
      )
      .toBe(true)
    await page.getByRole('button', { name: /^STA Uji/ }).click()
    await page.getByRole('button', { name: 'Hapus STA' }).click()
    await confirmDialog(page, 'Hapus STA STA Uji?', 'Hapus STA')
    await expect(page.getByRole('button', { name: /^STA Uji/ })).toHaveCount(0, { timeout: 15_000 })
  })
})

type SignMap = EdMap & {
  queryRenderedFeatures: (o: { layers: string[] }) => { properties: { label?: string; id?: string } }[]
}

/** Label rambu yang tergambar di layer `rp-sign` setelah lompat ke titik + zoom. */
async function signLabelsAt(page: import('@playwright/test').Page, lonlat: [number, number], zoom: number) {
  await screenAt(page, lonlat, zoom)
  return page.evaluate(() =>
    (window as unknown as { __fmsMap: SignMap }).__fmsMap
      .queryRenderedFeatures({ layers: ['rp-sign'] })
      .map((f) => f.properties.label ?? ''),
  )
}

/** Titik tengah ruas dari API jalan. */
async function segmentMid(page: import('@playwright/test').Page, id: string): Promise<[number, number]> {
  const r = await page.request.get(s('/api/site/roads'))
  const body = (await r.json()) as {
    data: {
      segments: { features: { properties: { id: string }; geometry: { coordinates: [number, number][] } }[] }
    }
  }
  const f = body.data.segments.features.find((x) => x.properties.id === id)
  if (!f) throw new Error(id)
  return f.geometry.coordinates[Math.floor(f.geometry.coordinates.length / 2)] as [number, number]
}

// Rambu: web saja (worker/simulator di stack bersama bisa kode lama, tidak dicek di sini).
test.describe('Rambu', () => {
  test.beforeAll(purgeE2eRoads)
  test.afterAll(purgeE2eRoads)

  // patok KM 1 HR-01 (sama dengan tes STA)
  const km1: [number, number] = [116.857117, -0.62712]

  test('Rambu tampil di Site Editor View', async ({ page }) => {
    await login(page, 'dispatcher')
    const created = await page.request.post(s('/api/site/road-signs'), {
      data: { signType: 'sharp_curve', label: 'E2E tikungan', lon: km1[0], lat: km1[1] },
    })
    expect(created.status()).toBe(201)
    const roads = page.waitForResponse((r) => r.url().includes('/api/site/roads') && r.ok())
    await page.goto('/site')
    await roads
    await expect.poll(() => signLabelsAt(page, km1, 17), { timeout: 15_000 }).toContain('E2E tikungan')
    await page.getByRole('button', { name: 'Tampilan peta' }).click()
    const rambu = page.getByRole('switch', { name: 'Rambu' })
    await expect(rambu).toBeChecked()
    await rambu.click()
    await expect(rambu).not.toBeChecked()
    await expect.poll(() => signLabelsAt(page, km1, 17)).toHaveLength(0)
  })

  test('Rambu batas speed menyembunyikan rambu otomatis ruas', async ({ page }) => {
    await login(page, 'dispatcher')
    const mid = await segmentMid(page, 'E02')
    const created = await page.request.post(s('/api/site/road-signs'), {
      data: { signType: 'speed_limit', speedLimitKmh: 80, label: 'E2E batas', lon: mid[0], lat: mid[1] },
    })
    expect(created.status()).toBe(201)
    const roads = page.waitForResponse((r) => r.url().includes('/api/site/roads') && r.ok())
    await page.goto('/site')
    await roads
    await page.waitForFunction(() => Boolean((window as unknown as { __fmsMap?: unknown }).__fmsMap))
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as unknown as { __fmsMap: EdMap }).__fmsMap
            .querySourceFeatures('roads')
            .some((f) => f.properties.id === 'E02' && f.properties.has_speed_sign === true),
        ),
      )
      .toBe(true)
  })

  test('Rambu: tambah, ubah, hapus', async ({ page }) => {
    await login(page, 'dispatcher')
    const roads = page.waitForResponse((r) => r.url().includes('/api/site/roads') && r.ok())
    await page.goto('/site/editor')
    await roads
    await page.getByRole('tab', { name: 'Rambu & STA' }).click()
    await page.getByRole('button', { name: 'Tambah rambu' }).click()
    const p = await screenAt(page, km1, 16)
    await page.mouse.click(p.x + 5, p.y + 3)
    // pilihan bercari: ketik lalu pilih opsi (ikon + nama)
    await page.getByRole('combobox', { name: 'Jenis rambu' }).click()
    await page.getByRole('textbox', { name: 'Cari' }).fill('batas')
    await page.getByRole('option', { name: 'Batas kecepatan' }).click()
    await expect(page.getByRole('combobox', { name: 'Jenis rambu' })).toContainText('Batas kecepatan')
    // 75 lalu 65: tetap jauh di atas batas jalan, tidak ada truk live yang jadi overspeed
    await page.getByLabel('Batas kecepatan (km/jam)').fill('75')
    await page.getByLabel('Teks', { exact: true }).fill('E2E batas 75')
    await page.getByRole('button', { name: 'Simpan' }).click()
    await expect(page.getByText(/disimpan/).first()).toBeVisible()
    const item = page.getByRole('button', { name: /Batas kecepatan 75/ })
    await expect(item).toBeVisible()
    await expect.poll(() => signLabelsAt(page, km1, 17), { timeout: 15_000 }).toContain('E2E batas 75')
    await item.click()
    await page.getByLabel('Batas kecepatan (km/jam)').fill('65')
    await page.getByRole('button', { name: 'Simpan' }).click()
    await expect(page.getByRole('button', { name: /Batas kecepatan 65/ })).toBeVisible({ timeout: 15_000 })
    await page.getByRole('button', { name: 'Hapus rambu' }).click()
    await confirmDialog(page, /^Hapus rambu Batas kecepatan 65/, 'Hapus rambu')
    await expect(page.getByRole('button', { name: /Batas kecepatan 65/ })).toHaveCount(0, { timeout: 15_000 })
  })

  test('Rambu: akses safety ditolak, Site Editor View tanpa tombol tambah', async ({ page }) => {
    await login(page, 'safety')
    expect((await page.request.post(s('/api/site/road-signs'), { data: {} })).status()).toBe(403)
    expect(
      (await page.request.patch(s('/api/site/road-signs/RS-0001'), { data: { isActive: false } })).status(),
    ).toBe(403)
    // tinggalkan halaman dulu: tanpa sesi ia pindah sendiri ke /login dan membatalkan goto berikutnya
    await page.goto('about:blank')
    await page.context().clearCookies({ name: 'fms_session' })
    await login(page, 'dispatcher')
    await page.goto('/site')
    await page.getByRole('tab', { name: 'Rambu & STA' }).click()
    await expect(page.getByText('Rambu', { exact: true }).first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Tambah rambu' })).toHaveCount(0)
  })
})

test.describe('Import DXF', () => {
  let imported: string[] = []
  test.afterAll(() => purgeRoadPoints(imported))

  test('Import DXF: pratinjau lalu simpan', async ({ page }) => {
    await login(page, 'dispatcher')
    const roads = page.waitForResponse((r) => r.url().includes('/api/site/roads') && r.ok())
    await page.goto('/site/editor')
    await roads
    await page.getByRole('tab', { name: 'Rambu & STA' }).click()
    await page.getByRole('button', { name: 'Import DXF' }).click()
    await page.getByLabel('File DXF (maks 5 MB)').setInputFiles('data/site/sample-import.dxf')
    await page.getByRole('button', { name: 'Pratinjau' }).click()
    const rows = page.getByRole('table', { name: 'Baris' }).locator('tbody tr')
    await expect(rows).toHaveCount(14)
    await expect(page.getByText('Lebih dari 30 m dari jalan')).toHaveCount(1)
    await expect(page.getByText('Blok belum dipetakan')).toHaveCount(1)
    await expect
      .poll(() =>
        // fitur bisa terulang per tile: hitung nomor baris yang unik
        page.evaluate(
          () =>
            new Set(
              (window as unknown as { __fmsMap: EdMap }).__fmsMap
                .querySourceFeatures('dxf-preview')
                .map((f) => f.properties.n),
            ).size,
        ),
      )
      .toBe(14)
    await page.screenshot({ path: 'output/e2e/site/dxf-preview.png' })
    // batas speed dilewati (stack bersama tidak berubah batasnya), logo dilewati
    await pickOption(
      page.getByRole('combobox', { name: 'Jenis rambu untuk RAMBU_BATAS_KECEPATAN' }),
      'Lewati',
    )
    await pickOption(page.getByRole('combobox', { name: 'Jenis rambu untuk LOGO_KONTRAKTOR' }), 'Lewati')
    const save = page.getByRole('button', { name: 'Simpan 10 baris' })
    await expect(save).toBeVisible()
    const res = page.waitForResponse((r) => r.url().endsWith('/api/site/road-signs/import'))
    await save.click()
    const body = (await (await res).json()) as { data: { ids: string[] } }
    imported = body.data.ids
    expect(imported).toHaveLength(10)
    await expect(page.getByText(/8 rambu dan 2 STA diimport/)).toBeVisible()
    // daftar rambu (dari /api/site/roads) memuat rambu sumber DXF
    await expect(page.getByText(/, dari DXF$/).first()).toBeVisible({ timeout: 15_000 })
    const geo = (await (await page.request.get(s('/api/site/roads'))).json()) as {
      data: { signs: { features: { properties: { id: string; source: string } }[] } }
    }
    const dxfSigns = geo.data.signs.features.filter((f) => imported.includes(f.properties.id))
    expect(dxfSigns).toHaveLength(8)
    expect(dxfSigns.every((f) => f.properties.source === 'dxf')).toBe(true)
  })
})
