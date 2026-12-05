/** SQL peta dasar yang dipakai mapconv (web punya repository sendiri). */
import type { BasemapErrorCode } from '@fms/shared'
import type { Db } from '../client'

/**
 * Ambil job: `queued` (atau `processing` sisa percobaan yang melempar error, diulang dari entri tertunda) jadi
 * `processing`. Aman karena cuma satu konsumen dan job diproses berurutan; `processing` milik proses yang mati sudah
 * jadi `failed` oleh `failInterruptedBasemaps` saat start. Syarat: mapconv jalan satu replika saja.
 * null = baris tidak ada atau sudah selesai (job dilewati).
 */
export async function claimBasemap(sql: Db, id: string): Promise<{ sourceKind: 'pdf' | 'tiff' } | null> {
  const [row] = await sql<{ sourceKind: 'pdf' | 'tiff' }[]>`
    UPDATE site_basemap SET status = 'processing', error_code = NULL, updated_at = now()
    WHERE id = ${id} AND status IN ('queued', 'processing')
    RETURNING source_kind`
  return row ?? null
}

/** Job `queued` paling lama: DB sumber kebenaran antrean (entri stream bisa hilang). null = antrean kosong. */
export async function oldestQueuedBasemap(sql: Db): Promise<string | null> {
  const [row] = await sql<{ id: string }[]>`
    SELECT id FROM site_basemap WHERE status = 'queued' ORDER BY created_at, id LIMIT 1`
  return row?.id ?? null
}

/** Upload yang tidak selesai lebih dari 24 jam jadi `failed` + `UPLOAD_ABANDONED`. Kembalikan id-nya. */
export async function failAbandonedUploads(sql: Db): Promise<string[]> {
  const rows = await sql<{ id: string }[]>`
    UPDATE site_basemap SET status = 'failed', error_code = 'UPLOAD_ABANDONED', processed_at = now(), updated_at = now()
    WHERE status = 'uploading' AND created_at < now() - interval '24 hours'
    RETURNING id`
  return rows.map((r) => r.id)
}

/** false = baris sudah tidak ada/bukan `processing` lagi (dihapus saat konversi). */
export async function markBasemapReady(
  sql: Db,
  id: string,
  r: { bounds: [number, number, number, number]; minZoom: number; maxZoom: number; bytes: number },
): Promise<boolean> {
  const [w, s, e, n] = r.bounds
  const res = await sql`
    UPDATE site_basemap SET status = 'ready', error_code = NULL,
           bounds = ST_MakeEnvelope(${w}, ${s}, ${e}, ${n}, 4326),
           min_zoom = ${r.minZoom}, max_zoom = ${r.maxZoom}, tiles_bytes = ${r.bytes},
           processed_at = now(), updated_at = now()
    WHERE id = ${id} AND status = 'processing'`
  return res.count > 0
}

export async function markBasemapFailed(sql: Db, id: string, code: BasemapErrorCode): Promise<void> {
  await sql`
    UPDATE site_basemap SET status = 'failed', error_code = ${code}, processed_at = now(), updated_at = now()
    WHERE id = ${id} AND status = 'processing'`
}

/** Semua job `processing` (mapconv mati di tengah) jadi `failed` + `INTERRUPTED`. Kembalikan jumlah baris. */
export async function failInterruptedBasemaps(sql: Db): Promise<number> {
  const rows = await sql`
    UPDATE site_basemap SET status = 'failed', error_code = 'INTERRUPTED', processed_at = now(), updated_at = now()
    WHERE status = 'processing'
    RETURNING id`
  return rows.length
}

/** Status baris untuk id yang punya file di volume peta (bersih-bersih file yatim). */
export async function basemapFileStates(
  sql: Db,
  ids: string[],
): Promise<Map<string, { status: string; updatedAt: Date }>> {
  const rows = await sql<{ id: string; status: string; updatedAt: Date }[]>`
    SELECT id, status, updated_at FROM site_basemap WHERE id = ANY(${ids})`
  return new Map(rows.map((r) => [r.id, { status: r.status, updatedAt: r.updatedAt }]))
}
