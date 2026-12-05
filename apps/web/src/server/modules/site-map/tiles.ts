import 'server-only'
import { existsSync, statSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmsRow } from '@fms/domain'
import { tilesFile } from './site-map.storage'

/** Koneksi MBTiles read-only per id; Map menjaga urutan pakai, jadi yang pertama = paling lama tidak dipakai. */
const MAX_OPEN = 8
const open = new Map<string, { db: DatabaseSync; mtime: number; ino: number }>()

function conn(id: string): DatabaseSync | null {
  const path = tilesFile(id)
  const st = statSync(path, { throwIfNoEntry: false })
  if (!st) {
    closeTiles(id)
    return null
  }
  const hit = open.get(id)
  // file diganti (id dipakai ulang setelah `make reset`): buka ulang supaya tidak membaca file lama
  if (hit && hit.mtime === st.mtimeMs && hit.ino === st.ino) {
    open.delete(id)
    open.set(id, hit)
    return hit.db
  }
  closeTiles(id)
  const db = new DatabaseSync(path, { readOnly: true })
  open.set(id, { db, mtime: st.mtimeMs, ino: st.ino })
  if (open.size > MAX_OPEN) {
    const [oldest] = open.keys()
    if (oldest) closeTiles(oldest)
  }
  return db
}

/** Tutup koneksi (dipanggil saat peta dasar dihapus). */
export function closeTiles(id: string): void {
  open.get(id)?.db.close()
  open.delete(id)
}

/** Tile XYZ dari MBTiles (skema TMS: baris dibalik). null = file atau tile tidak ada. */
export function readTile(id: string, z: number, x: number, y: number): Uint8Array | null {
  const db = conn(id)
  if (!db) return null
  const row = db
    .prepare('SELECT tile_data FROM tiles WHERE zoom_level = ? AND tile_column = ? AND tile_row = ?')
    .get(z, x, tmsRow(z, y)) as { tile_data: Uint8Array } | undefined
  return row?.tile_data ?? null
}

/** Ada file tile untuk id ini (bedakan 404 dan 204). File hilang dari disk: koneksi lamanya ikut ditutup. */
export function tilesExist(id: string): boolean {
  if (existsSync(tilesFile(id))) return true
  closeTiles(id)
  return false
}
