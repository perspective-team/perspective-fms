/**
 * Ganti profil site dari Pengaturan > Umum (role developer). Web menulis status `queued` di
 * `KEYS.siteProfileJob` lalu mengirim perintah ke channel `workerCommand`; worker:
 *   1. status `running`, simulator disuruh berhenti (`site_profile_reload`),
 *   2. loop konsumsi berhenti, tulisan tertunda di-flush,
 *   3. seed jalan sebagai proses anak dengan `SITE_PROFILE=<profil>`, kode yang sama dengan `make seed`
 *      (Docker: `node dist/seed.js` seperti `make seed-prod`; `make dev`: `pnpm seed`),
 *   4. selesai: audit_log + status `done` + event UI `site_changed profile`; gagal: status `error`,
 *   5. worker keluar. Docker (`restart: unless-stopped`) menyalakan worker dan simulator lagi dengan profil
 *      baru. Mode `make dev`: worker dan simulator tetap mati, jalankan ulang `make dev`.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import type { Db } from '@fms/db'
import {
  KEYS,
  type SiteChannels,
  type SiteProfileId,
  type SiteProfileJob,
  type SiteProfileStep,
  siteProfileJobSchema,
  type UiEvent,
} from '@fms/shared'
import { activeSiteProfile, resolveRepoPath } from '@fms/shared/config'
import type { Redis } from '@fms/shared/redis'

/** Perintah seed: bundel `seed.js` di sebelah `main.js` (image Docker), kalau tidak ada `pnpm seed` dari root repo. */
export function seedCommand(bundled = fileURLToPath(new URL('./seed.js', import.meta.url))): {
  cmd: string
  args: string[]
  cwd: string | undefined
} {
  if (existsSync(bundled))
    return { cmd: process.execPath, args: ['--enable-source-maps', bundled], cwd: undefined }
  return { cmd: 'pnpm', args: ['seed'], cwd: resolveRepoPath('.') }
}

/** Tahap seed dari baris stdout `run.ts`: master selesai = mulai histori, histori selesai = ringkasan. */
export function stepFromSeedLine(line: string): SiteProfileStep | null {
  if (line.startsWith('Master & peta:')) return 'history'
  if (line.startsWith('Histori ')) return 'summary'
  return null
}

/** Jalankan seed untuk `profile`. Tidak pernah throw: hasilnya ok atau pesan error terakhir dari seed. */
export function runSeed(
  profile: SiteProfileId,
  onStep: (s: SiteProfileStep) => void,
  cmd = seedCommand(),
): Promise<{ ok: true } | { ok: false; message: string }> {
  return new Promise((resolve) => {
    let stderr = ''
    const child = spawn(cmd.cmd, cmd.args, {
      cwd: cmd.cwd,
      env: { ...process.env, SITE_PROFILE: profile },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    createInterface({ input: child.stdout }).on('line', (line) => {
      const s = stepFromSeedLine(line)
      if (s) onStep(s)
    })
    // pesan seed bisa sangat panjang (error zod per baris data); disimpan awalnya saja
    child.stderr.on('data', (b: Buffer) => {
      if (stderr.length < 20_000) stderr += b.toString()
    })
    child.on('error', (err) => resolve({ ok: false, message: err.message }))
    child.on('close', (code) =>
      resolve(code === 0 ? { ok: true } : { ok: false, message: seedError(stderr, code) }),
    )
  })
}

/** Pesan error seed: mulai `Seed gagal:` (run.ts) kalau ada, dipotong 600 karakter. */
export function seedError(stderr: string, code: number | null): string {
  const at = stderr.indexOf('Seed gagal:')
  const msg = (at >= 0 ? stderr.slice(at) : stderr).trim().replace(/\s+/g, ' ')
  return msg ? msg.slice(0, 600) : `seed keluar dengan kode ${code}`
}

export async function readJob(redis: Redis): Promise<SiteProfileJob | null> {
  const raw = await redis.get(KEYS.siteProfileJob)
  if (!raw) return null
  try {
    const p = siteProfileJobSchema.safeParse(JSON.parse(raw))
    return p.success ? p.data : null
  } catch {
    return null
  }
}

type Log = { info: (o: object, m: string) => void; error: (o: object, m: string) => void }

/** Langkah 1 sampai 4 di atas. `stop` menghentikan loop worker dan menunggu tulisan tertunda selesai. */
export async function switchSiteProfile(p: {
  profile: SiteProfileId
  actor: string
  sql: Db
  redis: Redis
  channels: SiteChannels
  log: Log
  stop: () => Promise<void>
  run?: typeof runSeed
}): Promise<SiteProfileJob> {
  const now = new Date().toISOString()
  const prev = await readJob(p.redis)
  let job: SiteProfileJob = {
    state: 'running',
    profile: p.profile,
    from: prev?.from ?? activeSiteProfile(),
    actor: p.actor,
    step: 'stopping',
    message: null,
    requestedAt: prev?.requestedAt ?? now,
    finishedAt: null,
  }
  const save = async (patch: Partial<SiteProfileJob>) => {
    job = { ...job, ...patch }
    await p.redis.set(KEYS.siteProfileJob, JSON.stringify(job))
  }
  await save({})
  await p.redis.publish(p.channels.simCommand, JSON.stringify({ cmd: 'site_profile_reload' }))
  await p.stop()
  await save({ step: 'master' })
  p.log.info({ profile: p.profile }, 'ganti profil site: seed ulang dimulai')
  const r = await (p.run ?? runSeed)(p.profile, (step) => void save({ step }).catch(() => {}))
  // audit sesudah seed (audit_log ikut dikosongkan seed); gagal pun dicatat
  const data = r.ok ? { from: job.from, to: p.profile } : { from: job.from, to: p.profile, error: r.message }
  await p.sql`INSERT INTO audit_log (actor, action, entity, entity_id, data)
              VALUES (${p.actor}, 'site_profile_switch', 'site_profile', ${p.profile}, ${p.sql.json(data)})`.catch(
    (err) => p.log.error({ err }, 'audit ganti profil site gagal ditulis'),
  )
  if (!r.ok) {
    p.log.error({ profile: p.profile, message: r.message }, 'ganti profil site gagal')
    await save({ state: 'error', message: r.message, finishedAt: new Date().toISOString() })
    return job
  }
  await save({ state: 'done', finishedAt: new Date().toISOString() })
  const ev: UiEvent = { type: 'site_changed', data: { kind: 'profile', id: p.profile } }
  await p.redis.publish(p.channels.uiEvents, JSON.stringify(ev))
  p.log.info({ profile: p.profile }, 'ganti profil site selesai')
  return job
}
