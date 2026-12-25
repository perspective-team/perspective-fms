import { toast } from 'sonner'
import { create } from 'zustand'
import { ApiError, api } from '@/lib/api'
import { newClientId } from '@/lib/client-id'
import { tr } from '@/lib/i18n'
import { siteNow } from '@/lib/live/store'
import { readLocal, writeLocal } from './local'
import { useTablet } from './store'

/**
 * Antrean kiriman tablet yang belum dikonfirmasi server. Isinya tidak pernah disebut "terkirim" sebelum server
 * menjawab, tidak pernah dibuang diam-diam, dan membawa sesi pemiliknya supaya tidak terkirim atas nama operator lain.
 * Tidak pernah menyimpan PIN, daftar nama, foto, jawaban bugar selamat, atau pesan ketikan.
 */
export type QueueItem = {
  clientId: string
  sessionId: number
  unitId: string
  kind: 'status' | 'breakdown' | 'message'
  payload: Record<string, unknown>
  /** jam site saat operator menekan tombol */
  at: string
  /** teks untuk operator */
  label: string
  /** alasan server tidak menjalankannya; ada isinya = tidak dikirim lagi, tampil sampai operator menekan Mengerti */
  rejected?: string
}

const KEY = 'fms.tablet.queue'
export const QUEUE_MAX = 100
/** permintaan yang menggantung selama ini dianggap tidak sampai */
const TIMEOUT_MS = 10_000

const PATH = {
  status: '/api/tablet/status',
  breakdown: '/api/tablet/breakdown',
  message: '/api/tablet/messages',
} as const

/** Salinan antrean untuk layar. Sumbernya localStorage, selalu dibaca ulang sebelum diubah. */
export const useQueue = create<{ items: QueueItem[] }>(() => ({ items: [] }))

export function loadQueue(): QueueItem[] {
  let items: QueueItem[] = []
  try {
    const v = JSON.parse(readLocal(KEY) ?? '[]') as unknown
    if (Array.isArray(v)) items = v as QueueItem[]
  } catch {
    // isi rusak: tidak bisa dibaca lagi, dianggap kosong
  }
  useQueue.setState({ items })
  return items
}

function saveQueue(items: QueueItem[]): boolean {
  if (!writeLocal(KEY, items.length ? JSON.stringify(items) : null)) return false
  useQueue.setState({ items })
  return true
}

export const pendingOf = (items: QueueItem[]): QueueItem[] => items.filter((i) => !i.rejected)

/** Operator sudah membaca alasan kiriman yang ditolak. */
export function dismissRejected(): void {
  saveQueue(pendingOf(loadQueue()))
}

/** Pilihan terakhir di layar login kalau server menjawab tapi terus gagal memprosesnya. */
export function dropQueue(): void {
  saveQueue([])
}

type SyncResult = { clientId: string; outcome: 'applied' | 'recorded' | 'rejected'; message: string | null }
/** empty = tidak ada yang tertunda; offline = server tidak terjangkau; stuck = server menjawab tapi masih ada sisa */
export type FlushResult = 'empty' | 'offline' | 'stuck'

let flying: Promise<FlushResult> | null = null

/** Kirim semua yang tertunda, terlama dulu. Dipanggil bersamaan = menunggu kiriman yang sama. */
export function flushQueue(): Promise<FlushResult> {
  flying ??= flush().finally(() => {
    flying = null
  })
  return flying
}

async function flush(): Promise<FlushResult> {
  const tried = new Set<string>()
  for (;;) {
    const pending = pendingOf(loadQueue())
    if (pending.length === 0) return 'empty'
    // semua sudah dicoba di putaran ini: sisanya menunggu putaran berikutnya
    if (pending.every((i) => tried.has(i.clientId))) return 'stuck'
    for (const i of pending) tried.add(i.clientId)
    let results: SyncResult[]
    try {
      const items = pending.map(({ label: _, rejected: __, ...i }) => i)
      const r = await api<{ results: SyncResult[] }>('/api/tablet/sync', {
        method: 'POST',
        json: { items },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      results = r.results
    } catch (e) {
      // sesi tidak dikenal lagi: tidak ada yang bisa dikirim atas nama operator itu, tapi laporannya tetap tampil
      if (!(e instanceof ApiError) || e.status !== 401) return isUnreachable(e) ? 'offline' : 'stuck'
      const message = tr('Sesi sudah berakhir sebelum ini terkirim. Control room tidak menerimanya.')
      results = pending.map((i) => ({ clientId: i.clientId, outcome: 'rejected', message }))
    }
    apply(new Map(results.map((r) => [r.clientId, r])))
  }
}

function apply(results: Map<string, SyncResult>): void {
  const kept: QueueItem[] = []
  const notices: (() => void)[] = []
  for (const i of loadQueue()) {
    const r = i.rejected ? undefined : results.get(i.clientId)
    if (!r) kept.push(i)
    else if (r.outcome === 'applied')
      notices.push(() => toast.success(tr('Terkirim ke control room: {0}', i.label)))
    else if (r.message || r.outcome === 'rejected') {
      kept.push({ ...i, rejected: r.message ?? tr('Ditolak server.') })
      notices.push(() => toast.error(tr('Tidak diterima control room: {0}', i.label)))
    }
    // dicatat tanpa pesan = sudah diganti kiriman operator sendiri yang lebih baru
  }
  saveQueue(kept)
  for (const n of notices) n()
}

/** Tidak ada jawaban yang bisa dipercaya: putus, menggantung, atau server sedang mati. */
function isUnreachable(e: unknown): boolean {
  return !(e instanceof ApiError) || e.status < 400 || e.status >= 500
}

/**
 * Kirim aksi operator. Tersambung: langsung, dengan client id yang sama kalau akhirnya masuk antrean (balasan hilang
 * tidak menggandakan). Putus atau masih ada antrean: masuk antrean di belakangnya. `online` = aksi yang tidak boleh
 * menunggu (pesan ketikan, mulai kerja pertama). Ditolak server = ApiError dilempar, sama dengan `api()`.
 */
export async function sendOrQueue(a: {
  kind: QueueItem['kind']
  payload: Record<string, unknown>
  label: string
  clientId?: string
  online?: boolean
}): Promise<'sent' | 'queued' | 'refused'> {
  const { connected, session } = useTablet.getState()
  const clientId = a.clientId ?? newClientId()
  // jam operator menekan tombol, bukan jam sesudah permintaan menggantung
  const at = siteNow().toISOString()
  const waiting = pendingOf(loadQueue())
  if (a.online || !session || (connected && waiting.length === 0)) {
    try {
      await api(PATH[a.kind], {
        method: 'POST',
        json: { ...a.payload, clientId },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      return 'sent'
    } catch (e) {
      if (a.online || !session || !isUnreachable(e)) throw e
    }
  }
  if (a.kind !== 'message' && waiting.some((i) => i.kind === 'breakdown')) {
    toast.error(tr('Laporan breakdown masih menunggu terkirim. Kabari control room lewat radio.'))
    return 'refused'
  }
  const items = loadQueue()
  if (items.length >= QUEUE_MAX) {
    toast.error(tr('Antrean penuh ({0}). Ini TIDAK tersimpan, pakai radio.', QUEUE_MAX))
    return 'refused'
  }
  const item: QueueItem = { clientId, ...session, kind: a.kind, payload: a.payload, at, label: a.label }
  if (!saveQueue([...items, item])) {
    toast.error(tr('Tablet tidak bisa menyimpan. Ini TIDAK terkirim, pakai radio.'))
    return 'refused'
  }
  toast.warning(
    a.kind === 'breakdown'
      ? tr('Belum terkirim. Control room BELUM tahu, pakai radio.')
      : tr('Belum terkirim: {0}. Dikirim otomatis saat sinyal kembali.', a.label),
  )
  void flushQueue()
  return 'queued'
}

/** Kosongkan antrean sebelum sesi ditutup. Masih ada sisa = error, sesi jangan ditutup dulu. */
export async function flushBeforeClose(): Promise<void> {
  if ((await flushQueue()) !== 'empty')
    throw new ApiError(
      0,
      'QUEUE_PENDING',
      tr('Masih ada laporan yang belum terkirim. Tunggu sinyal, lalu coba lagi.'),
    )
}
