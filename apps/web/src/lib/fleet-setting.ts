/** DTO Setting fleet + Cari pengganti (dipakai server dan klien) dan teks isu editor fleet. */
import {
  classifyMatchFactor,
  type FleetCycleBase,
  type FleetIssue,
  type FleetMove,
  type FleetPlanFigures,
  type LoaderReplacementPlan,
  type ReplacementPlan,
} from '@fms/domain'
import type { FleetCalibration, HaulGroup, UnitStatus } from '@fms/shared'
import { fleetLimitMessage } from '@/lib/fleet-limit'
import { tr } from '@/lib/i18n'

export const MF_BAND_LABEL = (mf: number) => {
  const band = classifyMatchFactor(mf)
  return band === 'over'
    ? tr('Kelebihan truk')
    : band === 'under'
      ? tr('Kekurangan truk')
      : band === 'balanced'
        ? tr('Seimbang')
        : tr('Tanpa truk')
}

export type FleetCard = {
  id: string
  name: string
  isActive: boolean
  haulGroup: HaulGroup | null
  materialCode: string
  materialName: string
  materialUnit: string
  /** front loading, kunci fleet */
  loadGeofenceId: string
  loadName: string
  dumpGeofenceId: string | null
  dumpName: string | null
  haulKm: number | null
  truckIds: string[]
  calibration: FleetCalibration
  mfPlan: number
  seed: boolean
  deleteBlock: 'active' | 'seed' | 'used' | null
  updatedAt: string
  updatedByName: string | null
}

/** Front loading yang bisa jadi kunci fleet (geofence muat). */
export type FrontOption = {
  id: string
  name: string
  nodeId: string | null
  isActive: boolean
  materialCode: string | null
  /** waktu muat per truk (menit), dari Site Editor atau bawaan */
  loadMin: number
  usedBy: { id: string; name: string } | null
}

export type DumpOption = {
  id: string
  name: string
  nodeId: string | null
  materialCode: string | null
  isActive: boolean
}

export type TruckOption = {
  unitId: string
  modelId: string
  fleetId: string | null
  fleetName: string | null
  status: UnitStatus | null
  /** cuma pasangan model + material yang diisi (payload kosong = truk tidak cocok) */
  payloads: Record<string, number>
}

export type FleetSetting = {
  /** hauler terbanyak per fleet di site ini */
  maxTrucks: number
  /** perintah pindah fleet yang belum berlaku, ikut dihitung ke batas */
  moves: FleetMove[]
  fleets: FleetCard[]
  fronts: FrontOption[]
  dumps: DumpOption[]
  trucks: TruckOption[]
  materials: { code: string; name: string; unit: string; isActive: boolean }[]
}

export type RouteGeo = {
  edges: { edge: string; dir: 'forward' | 'reverse' }[]
  nodeIds: string[]
  lengthM: number
  geometry: { type: 'LineString'; coordinates: [number, number][] }
}

export type FleetPreview = {
  routeChanged: boolean
  haul: RouteGeo
  ret: RouteGeo
  base: FleetCycleBase
  plan: FleetPlanFigures
  truckModel: string
  mixedModels: boolean
}

export type FleetSaveResult = {
  id: string
  orders: { id: number; unitId: string }[]
  skipped: { unitId: string; reason: string }[]
}

/** Baris pratinjau import Excel (F-4). `n` = nomor baris di Excel. */
export type FleetImportRow = {
  n: number
  name: string
  loadGeofenceId: string | null
  materialCode: string | null
  dumpGeofenceId: string | null
  dumpName: string | null
  truckIds: string[]
  isActive: boolean
  /** new = akan dibuat, skip = nama fleet sudah ada (dilewati), error = ada isian salah */
  status: 'new' | 'skip' | 'error'
  errors: string[]
}

export type FleetImportPreview = {
  rows: FleetImportRow[]
  summary: { new: number; skip: number; error: number }
}

export type FleetImportResult = {
  created: { id: string; name: string }[]
  /** nama fleet yang sudah ada, dilewati */
  existing: string[]
  orders: FleetSaveResult['orders']
  skipped: FleetSaveResult['skipped']
}

export type ReplacementView =
  | {
      kind: 'loader'
      unitId: string
      modelId: string
      breakdownId: number
      fleet: {
        id: string
        name: string
        loaderUnitId: string | null
        materialCode: string
        materialName: string
        loadMin: number
        truckIds: string[]
      }
      plan: LoaderReplacementPlan
    }
  | { kind: 'not_needed'; unitId: string; reason: 'not_in_breakdown' | 'no_fleet' | 'unsupported' }
  | {
      kind: 'replaced'
      unitId: string
      breakdownId: number
      replacementUnitId: string
      /** status perintah truk pengganti; null untuk excavator (langsung berlaku) */
      orderStatus: string | null
    }
  | {
      kind: 'truck'
      unitId: string
      modelId: string
      breakdownId: number
      fleet: {
        id: string
        name: string
        loaderUnitId: string | null
        materialCode: string
        materialName: string
      }
      plan: ReplacementPlan
    }

/** Pesan isu editor fleet: apa yang salah + saran tindakan. */
export function fleetIssueText(issue: FleetIssue, names: { front?: string | null } = {}): string {
  const units = (issue.unitIds ?? []).join(', ')
  const front = names.front ?? tr('Front ini')
  switch (issue.code) {
    case 'name_required':
      return tr('Isi nama fleet minimal 3 huruf.')
    case 'name_taken':
      return tr('Nama {0} sudah dipakai fleet lain. Pakai nama lain.', issue.ref ?? '')
    case 'front_required':
      return tr('Pilih front loading.')
    case 'front_in_use':
      return tr(
        '{0} sedang dipakai {1} yang aktif. Nonaktifkan {1} dulu atau pilih front lain.',
        front,
        issue.ref ?? '',
      )
    case 'front_inactive':
      return tr('{0} nonaktif. Aktifkan di Site Editor atau pilih front lain.', front)
    case 'load_area_no_node':
      return tr('{0} belum terhubung ke jalan. Perluas areanya di Site Editor.', front)
    case 'material_required':
      return tr('Pilih material.')
    case 'material_inactive':
      return tr('Material {0} nonaktif. Pilih material yang aktif.', issue.ref ?? '')
    case 'dump_required':
      return tr('Pilih dumping point.')
    case 'dump_inactive':
      return tr('Dumping point ini nonaktif. Pilih dumping point lain.')
    case 'dump_no_node':
      return tr(
        'Dumping point ini belum terhubung ke jalan. Perluas areanya di Site Editor atau pilih titik lain.',
      )
    case 'dump_material_mismatch':
      return tr('Dumping point ini khusus material {0}. Pilih dumping point yang cocok.', issue.ref ?? '')
    case 'dump_same_as_load':
      return tr('Dumping point sama dengan front loading. Pilih dumping point lain.')
    case 'truck_model_incompatible':
      return tr('{0} tidak dikenal atau bukan hauler. Pilih truk lain.', units)
    case 'truck_no_payload':
      return tr('Payload {0} untuk material ini belum diisi. Isi di Master Data atau pilih truk lain.', units)
    case 'truck_unavailable':
      return tr('{0} sedang breakdown, offline, atau maintenance. Pilih truk lain.', units)
    case 'trucks_need_active':
      return tr('Fleet nonaktif tidak boleh punya truk. Aktifkan fleet atau kosongkan pilihan truk.')
    case 'too_many_trucks':
      return fleetLimitMessage(issue.ref ?? '', issue.unitIds?.length)
  }
}
