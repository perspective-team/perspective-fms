import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const toasts: [string, string][] = []
vi.mock('sonner', () => ({
  toast: Object.fromEntries(
    ['success', 'error', 'warning'].map((k) => [k, (m: string) => void toasts.push([k, m])]),
  ),
}))

const { loadQueue, pendingOf, sendOrQueue, flushQueue, flushBeforeClose, dismissRejected, QUEUE_MAX } =
  await import('./offline-queue')
const { useTablet } = await import('./store')

const store = new Map<string, string>()
let full = false
/** jawaban server per path; null = sinyal putus */
let server: ((path: string, body: Record<string, unknown>) => { status: number; body: unknown }) | null = null
const calls: { path: string; body: Record<string, unknown> }[] = []

type Sent = { clientId: string; sessionId: number; kind: string }
const itemsOf = (i: number) => (calls[i]?.body.items ?? []) as Sent[]
const accept = (outcome = 'applied', message: string | null = null) => {
  server = (path, body) =>
    path.endsWith('/sync')
      ? {
          status: 200,
          body: {
            data: {
              results: (body.items as Sent[]).map((i) => ({ clientId: i.clientId, outcome, message })),
            },
          },
        }
      : { status: 200, body: { data: {} } }
}

beforeEach(() => {
  store.clear()
  toasts.length = 0
  calls.length = 0
  full = false
  server = null
  vi.stubGlobal('window', { location: { pathname: '/bka/tablet' } })
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('QuotaExceededError')
      store.set(k, v)
    },
    removeItem: (k: string) => void store.delete(k),
  })
  vi.stubGlobal('fetch', async (path: string, init: { body: string }) => {
    const body = JSON.parse(init.body) as Record<string, unknown>
    calls.push({ path, body })
    if (!server) throw new TypeError('Failed to fetch')
    const r = server(path, body)
    return { ok: r.status < 400, status: r.status, json: async () => r.body }
  })
  loadQueue()
  useTablet.setState({ connected: false, session: { sessionId: 7, unitId: 'DT-101' } })
})
afterEach(async () => {
  await flushQueue()
  vi.unstubAllGlobals()
})

const standby = (label = 'Status: Hujan') =>
  sendOrQueue({ kind: 'status', payload: { status: 'standby', reasonCode: 'S01' }, label })
const breakdown = () =>
  sendOrQueue({
    kind: 'breakdown',
    payload: { categoryCode: 'B09', note: 'ban bocor' },
    label: 'Breakdown: ban',
  })

it('putus: masuk antrean, tidak pernah disebut terkirim, lalu dikirim terlama dulu saat sinyal kembali', async () => {
  expect(await standby('A')).toBe('queued')
  expect(await standby('B')).toBe('queued')
  expect(toasts.every(([kind, m]) => kind === 'warning' && m.startsWith('Belum terkirim'))).toBe(true)
  expect(await flushQueue()).toBe('offline')
  expect(loadQueue().map((i) => i.label)).toEqual(['A', 'B'])
  toasts.length = 0
  calls.length = 0
  accept()
  expect(await flushQueue()).toBe('empty')
  expect(calls).toHaveLength(1)
  expect(itemsOf(0).map((i) => [i.sessionId, i.kind])).toEqual([
    [7, 'status'],
    [7, 'status'],
  ])
  expect(toasts).toEqual([
    ['success', 'Terkirim ke control room: A'],
    ['success', 'Terkirim ke control room: B'],
  ])
  expect(store.size).toBe(0)
})

it('tersambung: langsung terkirim; balasan hilang masuk antrean dengan client id yang sama', async () => {
  useTablet.setState({ connected: true })
  accept()
  expect(await standby()).toBe('sent')
  expect(loadQueue()).toEqual([])
  server = null
  calls.length = 0
  expect(await standby()).toBe('queued')
  expect(calls[0]?.path).toBe('/bka/api/tablet/status')
  expect(loadQueue()[0]?.clientId).toBe(calls[0]?.body.clientId)
})

it('ditolak server saat tersambung: error dilempar, tidak mengantre', async () => {
  useTablet.setState({ connected: true })
  server = () => ({ status: 409, body: { error: { code: 'CONFLICT', message: 'Unit masih breakdown.' } } })
  await expect(standby()).rejects.toThrow('Unit masih breakdown.')
  expect(loadQueue()).toEqual([])
})

it('aksi yang tidak boleh menunggu tidak pernah masuk antrean', async () => {
  await expect(
    sendOrQueue({ kind: 'message', payload: { body: 'halo' }, label: 'halo', online: true }),
  ).rejects.toMatchObject({ code: 'NETWORK' })
  expect(loadQueue()).toEqual([])
})

it('breakdown yang belum terkirim: bilang control room belum tahu, status lain ditolak, pesan cepat boleh', async () => {
  await breakdown()
  expect(toasts.at(-1)).toEqual(['warning', 'Belum terkirim. Control room BELUM tahu, pakai radio.'])
  expect(await standby()).toBe('refused')
  expect(await breakdown()).toBe('refused')
  expect(await sendOrQueue({ kind: 'message', payload: { body: 'x', quickCode: 'Q01' }, label: 'x' })).toBe(
    'queued',
  )
  expect(loadQueue().map((i) => i.kind)).toEqual(['breakdown', 'message'])
})

it('penuh atau tablet tidak bisa menyimpan: ditolak dan bilang, yang lama tidak dibuang', async () => {
  for (let i = 0; i < QUEUE_MAX; i += 1) await standby(String(i))
  expect(await standby('lebih')).toBe('refused')
  expect(toasts.at(-1)).toEqual(['error', 'Antrean penuh (100). Ini TIDAK tersimpan, pakai radio.'])
  expect(loadQueue()).toHaveLength(QUEUE_MAX)
  expect(loadQueue()[0]?.label).toBe('0')
  store.clear()
  full = true
  expect(await standby()).toBe('refused')
  expect(toasts.at(-1)?.[1]).toContain('TIDAK terkirim')
})

it('ditolak atau cuma dicatat: tetap tampil dengan alasannya, tidak dikirim lagi, hilang sesudah Mengerti', async () => {
  await standby()
  await flushQueue()
  accept('recorded', 'Shift sudah ditutup control room. Hanya jadi catatan.')
  expect(await flushQueue()).toBe('empty')
  expect(loadQueue()).toMatchObject([{ rejected: 'Shift sudah ditutup control room. Hanya jadi catatan.' }])
  expect(toasts.some(([kind]) => kind === 'success')).toBe(false)
  calls.length = 0
  await flushQueue()
  expect(calls).toEqual([])
  dismissRejected()
  expect(loadQueue()).toEqual([])
})

it('dicatat tanpa alasan (diganti status yang lebih baru): hilang tanpa bilang terkirim', async () => {
  await standby()
  await flushQueue()
  toasts.length = 0
  accept('recorded')
  await flushQueue()
  expect(loadQueue()).toEqual([])
  expect(toasts).toEqual([])
})

it('server menjawab tanpa hasil: kiriman tetap menunggu, sesi tidak boleh ditutup dulu', async () => {
  await standby()
  await flushQueue()
  server = () => ({ status: 200, body: { data: { results: [] } } })
  expect(await flushQueue()).toBe('stuck')
  await expect(flushBeforeClose()).rejects.toMatchObject({ code: 'QUEUE_PENDING' })
  expect(pendingOf(loadQueue())).toHaveLength(1)
})

it('ganti operator: kiriman lama tetap membawa sesi pemiliknya; sesi tidak dikenal = tampil dengan alasan', async () => {
  await breakdown()
  await flushQueue()
  useTablet.setState({ session: { sessionId: 8, unitId: 'DT-101' } })
  server = () => ({ status: 401, body: { error: { code: 'TABLET_LOGIN_REQUIRED', message: 'x' } } })
  calls.length = 0
  await flushQueue()
  expect(itemsOf(0)[0]?.sessionId).toBe(7)
  expect(loadQueue()).toHaveLength(1)
  expect(loadQueue()[0]?.rejected).toContain('Control room tidak menerimanya')
})
