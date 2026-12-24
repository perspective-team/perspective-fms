import type { Db } from '@fms/db'
import { channelsFor, KEYS, type SiteProfileJob } from '@fms/shared'
import type { Redis } from '@fms/shared/redis'
import { describe, expect, it, vi } from 'vitest'
import { runSeed, seedCommand, seedError, stepFromSeedLine, switchSiteProfile } from './site-profile'

describe('seed ganti profil', () => {
  it('perintah seed: bundel dist/seed.js kalau ada, kalau tidak pnpm seed dari root repo', () => {
    expect(seedCommand('/tidak/ada/seed.js')).toMatchObject({ cmd: 'pnpm', args: ['seed'] })
    const bundled = seedCommand(new URL(import.meta.url).pathname)
    expect(bundled.cmd).toBe(process.execPath)
    expect(bundled.args.at(-1)).toBe(new URL(import.meta.url).pathname)
  })

  it('tahap dari baris stdout seed', () => {
    expect(stepFromSeedLine('Master & peta: unit=40')).toBe('history')
    expect(stepFromSeedLine('Histori 30 hari (12.0 dtk): cycle=1')).toBe('summary')
    expect(stepFromSeedLine('Profil site: wbn')).toBeNull()
  })

  it('runSeed: kode keluar 0 = ok, selain itu pesan stderr terakhir; env SITE_PROFILE diteruskan', async () => {
    const steps: string[] = []
    const ok = await runSeed('wbn', (s) => steps.push(s), {
      cmd: process.execPath,
      args: [
        '-e',
        'if (process.env.SITE_PROFILE === "wbn") console.log("Master & peta: x=1"); console.log("Histori 1 hari")',
      ],
      cwd: undefined,
    })
    expect(ok).toEqual({ ok: true })
    expect(steps).toEqual(['history', 'summary'])
    const bad = await runSeed('wbn', () => {}, {
      cmd: process.execPath,
      args: [
        '-e',
        'console.error("log lain\\nSeed gagal: units.json tidak valid: [\\n  1\\n]"); process.exit(1)',
      ],
      cwd: undefined,
    })
    expect(bad).toEqual({ ok: false, message: 'Seed gagal: units.json tidak valid: [ 1 ]' })
  })

  it('seedError: tanpa stderr = kode keluar', () => {
    expect(seedError('', 2)).toBe('seed keluar dengan kode 2')
    expect(seedError('x'.repeat(1000), 1)).toHaveLength(600)
  })
})

function fakes(prev: SiteProfileJob | null) {
  const store = new Map<string, string>()
  if (prev) store.set(KEYS.siteProfileJob, JSON.stringify(prev))
  const published: [string, string][] = []
  const redis = {
    get: async (k: string) => store.get(k) ?? null,
    set: async (k: string, v: string) => {
      store.set(k, v)
      return 'OK'
    },
    publish: async (ch: string, msg: string) => {
      published.push([ch, msg])
      return 1
    },
  } as unknown as Redis
  const audit: unknown[][] = []
  const sql = Object.assign(
    (_s: TemplateStringsArray, ...v: unknown[]) => {
      audit.push(v)
      return Promise.resolve([])
    },
    { json: (x: unknown) => x },
  ) as unknown as Db
  const job = () => JSON.parse(store.get(KEYS.siteProfileJob) ?? 'null') as SiteProfileJob
  return { redis, sql, audit, published, job }
}

const queued: SiteProfileJob = {
  state: 'queued',
  profile: 'wbn',
  from: 'bka',
  actor: 'developer',
  step: 'queued',
  message: null,
  requestedAt: '2026-12-01T10:00:00.000Z',
  finishedAt: null,
}
const log = { info: () => {}, error: () => {} }

describe('switchSiteProfile', () => {
  it('berhasil: simulator disuruh berhenti, loop berhenti sebelum seed, audit, status done, event UI', async () => {
    const f = fakes(queued)
    const order: string[] = []
    const stop = vi.fn(async () => {
      order.push('stop')
    })
    const job = await switchSiteProfile({
      profile: 'wbn',
      actor: 'developer',
      sql: f.sql,
      redis: f.redis,
      channels: channelsFor('bka'),
      log,
      stop,
      run: async (_p, onStep) => {
        order.push('seed')
        onStep('history')
        return { ok: true }
      },
    })
    expect(order).toEqual(['stop', 'seed'])
    expect(f.published[0]).toEqual(['bka:cmd:sim', JSON.stringify({ cmd: 'site_profile_reload' })])
    expect(f.published.at(-1)?.[0]).toBe('bka:ui:events')
    expect(job).toMatchObject({ state: 'done', from: 'bka', requestedAt: queued.requestedAt })
    expect(f.job().state).toBe('done')
    expect(f.audit[0]).toEqual(['developer', 'wbn', { from: 'bka', to: 'wbn' }])
  })

  it('seed gagal: status error dengan pesan, audit tetap ditulis, tanpa event UI', async () => {
    const f = fakes(queued)
    const job = await switchSiteProfile({
      profile: 'wbn',
      actor: 'developer',
      sql: f.sql,
      redis: f.redis,
      channels: channelsFor('bka'),
      log,
      stop: async () => {},
      run: async () => ({ ok: false, message: 'Seed gagal: x' }),
    })
    expect(job).toMatchObject({ state: 'error', message: 'Seed gagal: x' })
    expect(f.job().state).toBe('error')
    expect(f.audit[0]?.[2]).toEqual({ from: 'bka', to: 'wbn', error: 'Seed gagal: x' })
    expect(f.published.some(([ch]) => ch === 'bka:ui:events')).toBe(false)
  })
})
