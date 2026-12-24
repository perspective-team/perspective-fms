// Cache per proses milik satu site: nilai site A tidak pernah terbaca di site B, juga kalau pemuatannya bersilang.
import { mkdir, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { currentShiftSchedule, SCHEDULE_ORIGIN, type ShiftSchedule } from '@fms/domain'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SiteCtx } from './site-context'
import { setTestSite, TEST_SITE } from './test-site'

vi.mock('server-only', () => ({}))
vi.mock('@/server/redis', () => ({ redis: () => ({ status: 'ready', get: async () => '1' }) }))
vi.mock('@/server/ops', () => ({ publishOps: vi.fn(async () => {}), publishUi: vi.fn(async () => {}) }))
vi.mock('@/server/logger', () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }))
vi.mock('@/server/db', () => ({ db: () => ({ begin: async (fn: (tx: unknown) => unknown) => fn({}) }) }))
vi.mock('@/server/modules/units/units.controller', () => ({
  siteNow: async () => new Date('2026-12-23T02:00:00Z'),
}))

const loadShiftSchedule = vi.fn<() => Promise<ShiftSchedule>>()
const loadRoadSegments = vi.fn<() => Promise<unknown[]>>()
const loadSettings = vi.fn()
vi.mock('@fms/db', async (orig) => ({
  ...(await orig<object>()),
  loadShiftSchedule,
  loadRoadSegments,
  loadRoadNodes: async () => [
    { id: currentSite().id, kind: 'x', name: 'x', geometry: { coordinates: [0, 0] } },
  ],
  // sidik jari sama di dua site: bukan kunci ini yang memisahkan
  roadNetworkKey: async () => 'k',
}))
vi.mock('@/server/modules/settings/settings.repository', () => ({
  load: loadSettings,
  save: vi.fn(),
  updateTargetsFrom: vi.fn(),
  audit: vi.fn(),
  materialCodes: async () => [],
  lastUpdate: async () => ({ updatedAt: null, updatedBy: null }),
}))

const { currentSite, runWithSite } = await import('./site-context')
const { invalidateShiftSchedule, setSiteSchedule, syncShiftSchedule } = await import('./shift-schedule')
const settings = await import('./modules/settings/settings.service')
const { resetRoadGraph, roadGraph } = await import('./modules/routes/road-graph')
const { closeTiles, readTile } = await import('./modules/site-map/tiles')

const WBN: SiteCtx = { id: 'wbn', name: 'WBN', redisDb: 1 }
const MBMA: SiteCtx = { id: 'mbma', name: 'MBMA', redisDb: 2 }

const schedule = (dsStart: string): ShiftSchedule => [
  {
    effectiveFrom: SCHEDULE_ORIGIN,
    transitionStart: null,
    dsStart,
    nsStart: '19:00',
    dsIshomaStart: '12:30',
    nsIshomaStart: '00:30',
  },
]
const S: Record<string, ShiftSchedule> = { wbn: schedule('07:00'), mbma: schedule('05:00') }
const jadwal = () => S[currentSite().id] as ShiftSchedule

beforeEach(() => {
  setTestSite(null)
  loadShiftSchedule.mockReset().mockImplementation(async () => jadwal())
  loadRoadSegments.mockReset().mockResolvedValue([])
  loadSettings.mockReset().mockImplementation(async () => ({
    rules: { idle: { min_minutes: currentSite().id === 'wbn' ? 11 : 22 } },
    targets: {},
  }))
  for (const s of [WBN, MBMA])
    runWithSite(s, () => {
      invalidateShiftSchedule()
      resetRoadGraph()
    })
})
afterEach(() => setTestSite(TEST_SITE))

it('jadwal shift: dua site memuat bersamaan, masing-masing dapat jadwalnya', async () => {
  const run = (s: SiteCtx) =>
    runWithSite(s, async () => {
      const loaded = await syncShiftSchedule()
      await new Promise((r) => setTimeout(r, 5))
      return [loaded, currentShiftSchedule()]
    })
  const [a, b] = await Promise.all([run(WBN), run(MBMA)])
  expect(a).toEqual([S.wbn, S.wbn])
  expect(b).toEqual([S.mbma, S.mbma])
  expect(loadShiftSchedule).toHaveBeenCalledTimes(2)
})

it('jadwal shift: simpan di WBN tidak membuang cache MBMA', async () => {
  await runWithSite(WBN, syncShiftSchedule)
  await runWithSite(MBMA, syncShiftSchedule)
  const baru = schedule('06:00')
  runWithSite(WBN, () => {
    invalidateShiftSchedule()
    setSiteSchedule(baru)
  })
  expect(runWithSite(WBN, currentShiftSchedule)).toBe(baru)
  expect(runWithSite(MBMA, currentShiftSchedule)).toBe(S.mbma)
  await runWithSite(MBMA, syncShiftSchedule)
  expect(loadShiftSchedule).toHaveBeenCalledTimes(2)
})

it('jadwal shift: DB gagal di WBN memakai jadwal WBN, bukan MBMA', async () => {
  await runWithSite(WBN, syncShiftSchedule)
  await runWithSite(MBMA, syncShiftSchedule)
  runWithSite(WBN, invalidateShiftSchedule)
  loadShiftSchedule.mockRejectedValueOnce(new Error('db mati'))
  expect(await runWithSite(WBN, syncShiftSchedule)).toBe(S.wbn)
})

it('settings: nilai WBN tidak terbaca di MBMA', async () => {
  const idle = async () => (await settings.effectiveConfig()).rules.idle.min_minutes
  expect(await runWithSite(WBN, idle)).toBe(11)
  expect(await runWithSite(MBMA, idle)).toBe(22)
  await runWithSite(WBN, () => settings.save({ rules: {}, targets: {} }, 'admin'))
  loadSettings.mockClear()
  await runWithSite(MBMA, idle)
  expect(loadSettings).not.toHaveBeenCalled()
  await runWithSite(WBN, idle)
  expect(loadSettings).toHaveBeenCalledTimes(1)
})

it('road graph: rute WBN tidak dipakai MBMA, gagal muat di WBN tidak menghapus graph MBMA', async () => {
  const wbn = await runWithSite(WBN, roadGraph)
  const mbma = await runWithSite(MBMA, roadGraph)
  expect([...wbn.nodes.keys()]).toEqual(['wbn'])
  expect([...mbma.nodes.keys()]).toEqual(['mbma'])
  runWithSite(WBN, resetRoadGraph)
  loadRoadSegments.mockRejectedValueOnce(new Error('db mati'))
  await expect(runWithSite(WBN, roadGraph)).rejects.toThrow('db mati')
  expect(await runWithSite(MBMA, roadGraph)).toBe(mbma)
  expect([...(await runWithSite(WBN, roadGraph)).nodes.keys()]).toEqual(['wbn'])
})

it('tile BM-0001 ada di dua site: isi yang terbaca milik site-nya', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'site-caches-'))
  vi.stubEnv('SITE_MAPS_DIR', dir)
  for (const [s, isi] of [
    [WBN, 1],
    [MBMA, 2],
  ] as const) {
    await mkdir(join(dir, s.id, 'tiles'), { recursive: true })
    const db = new DatabaseSync(join(dir, s.id, 'tiles', 'BM-0001.mbtiles'))
    db.exec('CREATE TABLE tiles (zoom_level int, tile_column int, tile_row int, tile_data blob)')
    db.prepare('INSERT INTO tiles VALUES (0, 0, 0, ?)').run(new Uint8Array([isi]))
    db.close()
  }
  const baca = () => readTile('BM-0001', 0, 0, 0)
  expect(runWithSite(WBN, baca)).toEqual(new Uint8Array([1]))
  expect(runWithSite(MBMA, baca)).toEqual(new Uint8Array([2]))
  // menutup peta WBN tidak menutup koneksi MBMA
  const close = vi.spyOn(DatabaseSync.prototype, 'close')
  runWithSite(WBN, () => closeTiles('BM-0001'))
  expect(close).toHaveBeenCalledTimes(1)
  expect(runWithSite(MBMA, baca)).toEqual(new Uint8Array([2]))
  runWithSite(MBMA, () => closeTiles('BM-0001'))
  close.mockRestore()
  vi.unstubAllEnvs()
})
