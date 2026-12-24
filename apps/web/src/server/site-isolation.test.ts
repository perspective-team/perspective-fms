// Dua site di satu proses web tidak pernah tercampur, walau request-nya bersilang.
// WBN dan MBMA memakai koneksi terpisah ke database bka yang asli (keduanya belum tentu ada di laptop). Penanda isi
// tiap site diambil dari koneksi yang menjawab, jadi query yang salah koneksi ikut ketahuan. Redis di-mock.
import { AsyncLocalStorage } from 'node:async_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Db, DbTx, SiteRow } from '@fms/db'
import { dbReady, testDbUrl } from '@fms/db/test-db'
import { currentShiftSchedule, fmtTime, SCHEDULE_ORIGIN, type ShiftSchedule, siteTimeZone } from '@fms/domain'
import type { UiEvent } from '@fms/shared'
import { activeSiteProfile } from '@fms/shared/config'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SiteCtx } from './site-context'
import { setTestSite, TEST_SITE } from './test-site'

const WBN: SiteCtx = { id: 'wbn', name: 'WBN', redisDb: 1 }
const MBMA: SiteCtx = { id: 'mbma', name: 'MBMA', redisDb: 2 }
const DS_START: Record<string, string> = { wbn: '07:00', mbma: '05:00' }
const IDLE: Record<string, number> = { wbn: 11, mbma: 22 }

const pools = new Map<string, Db>()
/** true = `db()` membuka schema site yang sungguhan */
let realSites = false

/** Site pemilik koneksi, dijawab Postgres. */
async function ownerOf(sql: Db | DbTx): Promise<string> {
  const [r] = await sql<{ name: string }[]>`SELECT current_setting('application_name') AS name`
  return r?.name ?? ''
}

vi.mock('server-only', () => ({}))
vi.mock('./logger', () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }))
vi.mock('next/headers', () => ({ headers: vi.fn(), cookies: async () => ({ get: () => undefined }) }))

/** Pengganti alamat request: `requestSite()` membaca site dari sini. */
const incoming = new AsyncLocalStorage<SiteCtx>()
vi.mock('./site-context', async (orig) => ({
  ...(await orig<object>()),
  requestSite: async () => incoming.getStore(),
}))

vi.mock('@fms/db', async (orig) => {
  const real = await orig<typeof import('@fms/db')>()
  return {
    ...real,
    siteDb: (id: string, opts: object) => {
      if (realSites) return real.siteDb(id, opts)
      let sql = pools.get(id)
      if (!sql) {
        sql = real.createDb(testDbUrl(), { max: 2, applicationName: id })
        pools.set(id, sql)
      }
      return sql
    },
    loadShiftSchedule: async (sql: Db): Promise<ShiftSchedule> => {
      const [first] = await real.loadShiftSchedule(sql)
      const dsStart = DS_START[await ownerOf(sql)] ?? ''
      return [
        { ...(first as ShiftSchedule[0]), effectiveFrom: SCHEDULE_ORIGIN, transitionStart: null, dsStart },
      ]
    },
    loadSettings: async (sql: Db) => {
      const loaded = await real.loadSettings(sql)
      return { ...loaded, rules: { idle: { min_minutes: IDLE[await ownerOf(sql)] } } }
    },
    loadRoadSegments: async () => [],
    loadRoadNodes: async (sql: Db) => {
      const [first] = await real.loadRoadNodes(sql)
      return [{ ...first, id: await ownerOf(sql) }]
    },
  }
})

/** "nomor Redis, channel" tiap publish */
const sent = new Set<string>()
vi.mock('@fms/shared/redis', () => ({
  createRedis: (_name: string, { db }: { db: number }) => {
    const client = {
      status: 'ready',
      get: async () => '1',
      publish: (ch: string) => {
        sent.add(`${db} ${ch}`)
        return client
      },
      pipeline: () => client,
      exec: async () => [],
    }
    return client
  },
}))

const { closeAllDb, coreDb, listSites } = await import('@fms/db')
const { currentSite, runWithSite } = await import('./site-context')
const { logger } = await import('./logger')
const { db } = await import('./db')
const { handle } = await import('./http')
const { publishUi } = await import('./ops')
const { afterCommit } = await import('./after-commit')
const { invalidateShiftSchedule, syncShiftSchedule } = await import('./shift-schedule')
const { effectiveConfig } = await import('./modules/settings/settings.service')
const { resetRoadGraph, roadGraph } = await import('./modules/routes/road-graph')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)
const registered: SiteRow[] = ready ? (await listSites(coreDb())).filter((s) => s.isActive) : []

const ROUNDS = 20
/** Tiap putaran menunggu database, dan laptop bisa sedang sibuk. */
const TIMEOUT_MS = 60_000
const AT = '2026-12-23T00:00:00Z'
const EV: UiEvent = { type: 'site_changed', data: { kind: 'rules' } }
const pause = () => sleep(Math.random() * 5)

/** Semua site mengerjakan `fn` bersamaan, `ROUNDS` putaran, tiap putaran satu konteks baru seperti request. */
function interleave<T>(sites: SiteCtx[], fn: (s: SiteCtx, round: number) => Promise<T>): Promise<T[][]> {
  return Promise.all(
    sites.map(async (s) => {
      const out: T[] = []
      for (let i = 0; i < ROUNDS; i++) {
        out.push(await runWithSite(s, () => fn(s, i)))
        await pause()
      }
      return out
    }),
  )
}
const everyRound = <T>(v: T): T[] => Array<T>(ROUNDS).fill(v)

/** Semua yang dibaca satu request, dengan jeda di antaranya supaya site lain sempat menyela. */
async function readAll(s: SiteCtx, round: number) {
  // sebagian putaran memuat ulang dari database, sisanya membaca cache
  if (round % 3 === 0) {
    invalidateShiftSchedule()
    resetRoadGraph()
  }
  await pause()
  const [loaded] = await syncShiftSchedule()
  await pause()
  const cfg = await effectiveConfig()
  await pause()
  const graph = await roadGraph()
  await pause()
  await publishUi(EV, s.id)
  await pause()
  return {
    site: currentSite().id,
    profile: activeSiteProfile(),
    tz: siteTimeZone(),
    jam: fmtTime(AT),
    loaded: loaded?.dsStart,
    active: currentShiftSchedule()[0]?.dsStart,
    idle: cfg.rules.idle.min_minutes,
    nodes: [...graph.nodes.keys()],
    db: await ownerOf(db()),
  }
}
const expected = (id: 'wbn' | 'mbma') => ({
  site: id,
  profile: id,
  tz: id === 'wbn' ? 'Asia/Jayapura' : 'Asia/Makassar',
  jam: id === 'wbn' ? '09.00' : '08.00',
  loaded: DS_START[id],
  active: DS_START[id],
  idle: IDLE[id],
  nodes: [id],
  db: id,
})

describe.skipIf(skip)('dua site bersilang di satu proses (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make site-add SITE=bka`, lalu ulangi tes ini.')
  })
  beforeEach(() => {
    // tanpa site bawaan: konteks yang hilang harus melempar, bukan jatuh ke bka
    setTestSite(null)
    sent.clear()
  })
  afterAll(async () => {
    setTestSite(TEST_SITE)
    await Promise.all([closeAllDb(), ...[...pools.values()].map((sql) => sql.end({ timeout: 5 }))])
  })

  it(
    'zona waktu, jadwal, settings, rute, dan channel selalu milik site-nya',
    async () => {
      const [wbn, mbma] = await interleave([WBN, MBMA], readAll)
      expect(wbn).toEqual(everyRound(expected('wbn')))
      expect(mbma).toEqual(everyRound(expected('mbma')))
      expect([...sent].sort()).toEqual([
        '1 wbn:ui:events',
        '1 wbn:ui:unit:wbn',
        '2 mbma:ui:events',
        '2 mbma:ui:unit:mbma',
      ])
    },
    TIMEOUT_MS,
  )

  it(
    'setTimeout, setInterval, dan callback sesudah commit memakai site pembuatnya',
    async () => {
      const [wbn, mbma] = await interleave([WBN, MBMA], async () => {
        const seen: string[] = []
        const see = () => seen.push(`${currentSite().id} ${fmtTime(AT)}`)
        await new Promise<void>((done) => {
          setTimeout(() => {
            see()
            done()
          }, Math.random() * 5)
        })
        await new Promise<void>((done) => {
          const timer = setInterval(() => {
            if (see() < 3) return
            clearInterval(timer)
            done()
          }, 1)
        })
        await db().begin((tx) => tx`SELECT 1`)
        await afterCommit('tes', async () => {
          await pause()
          see()
        })
        return seen
      })
      expect(wbn).toEqual(everyRound(Array(4).fill('wbn 09.00')))
      expect(mbma).toEqual(everyRound(Array(4).fill('mbma 08.00')))
    },
    TIMEOUT_MS,
  )

  it(
    'di dalam db().begin site tidak berubah sesudah query',
    async () => {
      const [wbn, mbma] = await interleave([WBN, MBMA], () =>
        db().begin(async (tx) => {
          const before = currentSite().id
          const owner = await ownerOf(tx)
          const after = currentSite().id
          await pause()
          await tx`SELECT 1`
          return [before, owner, after, currentSite().id]
        }),
      )
      expect(wbn).toEqual(everyRound(Array(4).fill('wbn')))
      expect(mbma).toEqual(everyRound(Array(4).fill('mbma')))
    },
    TIMEOUT_MS,
  )

  // jalan sendiri begitu `core.site` punya dua site aktif (`make site-add SITE=<id>`)
  it.skipIf(registered.length < 2)(
    'current_schema() sama dengan currentSite().id',
    async () => {
      realSites = true
      try {
        const got = await interleave(registered, async () => {
          await pause()
          const [r] = await db()<{ schema: string }[]>`SELECT current_schema() AS schema`
          return [r?.schema, currentSite().id]
        })
        expect(got).toEqual(registered.map((s) => everyRound([s.id, s.id])))
      } finally {
        realSites = false
      }
    },
    TIMEOUT_MS,
  )

  it(
    'request gagal di WBN tidak mengubah hasil MBMA yang sedang jalan',
    async () => {
      const broken = handle(async () => {
        invalidateShiftSchedule()
        resetRoadGraph()
        await db().begin(async (tx) => {
          await pause()
          await tx`SELECT 1 / 0`
        })
        return new Response()
      })
      const read = handle(async (s: SiteCtx, round: number) => Response.json(await readAll(s, round)))
      for (let i = 0; i < ROUNDS; i++) {
        const [failed, fine] = await Promise.all([
          // masuk saat MBMA sudah di tengah jalan
          pause().then(() => incoming.run(WBN, broken)),
          incoming.run(MBMA, () => read(MBMA, i)),
        ])
        expect(failed.status).toBe(500)
        // 22012 = pembagian nol di query yang sengaja digagalkan, bukan 500 karena sebab lain
        expect(logger.error).toHaveBeenLastCalledWith(
          { err: expect.objectContaining({ code: '22012' }) },
          'unhandled error',
        )
        expect(await fine.json()).toEqual(expected('mbma'))
      }
      expect(await (await incoming.run(WBN, () => read(WBN, 1))).json()).toEqual(expected('wbn'))
    },
    TIMEOUT_MS,
  )
})
