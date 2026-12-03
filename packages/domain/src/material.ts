/** Aturan murni material: label satuan, stripping ratio dari jenis, pilihan kotak KPI, payload nominal, kunci. */
import type { MaterialKind, MaterialUnit, MaterialUsage } from '@fms/shared'

const UNIT_LABEL: Record<MaterialUnit, string> = { BCM: 'BCM', TON: 'ton', WMT: 'WMT' }

export function unitLabel(unit: MaterialUnit): string {
  return UNIT_LABEL[unit] ?? unit
}

export function fuelRatioUnit(unit: MaterialUnit): string {
  return `L/${unitLabel(unit)}`
}

/** Stripping ratio = total waste / total product (satuan masing-masing material). Null kalau product 0. */
export function stripRatio(rows: readonly { kind: MaterialKind; volume: number }[]): number | null {
  let waste = 0
  let product = 0
  for (const r of rows) {
    if (r.kind === 'waste') waste += r.volume
    else product += r.volume
  }
  return product > 0 ? waste / product : null
}

const bySortCode = (a: { sort: number; code: string }, b: { sort: number; code: string }) =>
  a.sort - b.sort || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0)

export const KPI_MATERIAL_MAX = 3

/** Kotak material di KPI strip: aktif dan punya target atau produksi, urut sort lalu kode, maksimal `max`. */
export function pickKpiMaterials<
  T extends { code: string; active: boolean; sort: number; target: number; actual: number },
>(rows: readonly T[], max = KPI_MATERIAL_MAX): T[] {
  return rows
    .filter((r) => r.active && (r.target > 0 || r.actual > 0))
    .sort(bySortCode)
    .slice(0, max)
}

/** Material waste aktif pertama (urut sort lalu kode), dipakai fuel ratio utama dan material default. */
export function primaryWaste<
  T extends { code: string; kind: MaterialKind; sort: number; active?: boolean; isActive?: boolean },
>(rows: readonly T[]): T | null {
  return (
    rows.filter((r) => r.kind === 'waste' && (r.active ?? r.isActive ?? true)).sort(bySortCode)[0] ?? null
  )
}

export type PayloadRow = { modelId: string; materialCode: string; payload: number }
export type NominalPayload = { payload: number; source: 'exact' | 'model_first' | 'none' }

/**
 * Payload nominal model + material. Pasangan belum diisi: payload pertama model itu (urutan array),
 * supaya produksi dan MF tidak jadi 0. Tidak ada sama sekali: 0 dengan source 'none'.
 */
export function nominalPayload(
  rows: readonly PayloadRow[],
  modelId: string,
  materialCode: string,
): NominalPayload {
  const exact = rows.find((r) => r.modelId === modelId && r.materialCode === materialCode)
  if (exact) return { payload: exact.payload, source: 'exact' }
  const first = rows.find((r) => r.modelId === modelId)
  if (first) return { payload: first.payload, source: 'model_first' }
  return { payload: 0, source: 'none' }
}

/** Satuan/jenis terkunci begitu ada ritase atau target; hapus cuma kalau tidak dipakai sama sekali. */
export function materialLocks(u: MaterialUsage): { unitKindLocked: boolean; deletable: boolean } {
  return {
    unitKindLocked: u.cycles > 0 || u.targets > 0,
    deletable: u.fleets + u.geofences + u.cycles + u.targets === 0,
  }
}

/** Target shift baru yang boleh dibuat: cuma material aktif yang masih ada dan target > 0. */
export function shiftTargetsToEnsure(
  perShift: Record<string, number>,
  materials: readonly { code: string; isActive: boolean }[],
): Record<string, number> {
  const active = new Set(materials.filter((m) => m.isActive).map((m) => m.code))
  const out: Record<string, number> = {}
  for (const [code, target] of Object.entries(perShift))
    if (active.has(code) && target > 0) out[code] = target
  return out
}
