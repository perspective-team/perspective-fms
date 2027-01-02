import type { AlertLite, AlertType, UnitActivity, UnitClass, UnitStatus } from '@fms/shared'
import { localized } from '@/lib/i18n'

/** Unit running = Operasi + Delay (keputusan 30 Des 2026, sama dengan laporan haul, docs/03-domain-mining.md). */
export const runningUnits = (u: { operating: number; delay: number }) => u.operating + u.delay

export const STATUS_LABEL: Record<UnitStatus, string> = localized(
  localized(
    localized({
      operating: 'Operasi',
      delay: 'Delay',
      standby: 'Standby',
      breakdown: 'Breakdown',
      maintenance: 'Maintenance',
      offline: 'Offline',
    }),
  ),
)

/** Teks alasan untuk lencana status: "S06 Menunggu perintah", cuma kode kalau namanya belum ada. Di sini (bukan queries.ts) supaya server boleh impor. */
export function reasonText(code: string | null | undefined, name: string | null): string | null {
  if (!code) return null
  return name ? `${code} ${name}` : code
}

/** Kelas warna token per status (selalu dipakai bersama label/ikon, bukan warna saja). */
export const STATUS_DOT: Record<UnitStatus, string> = {
  operating: 'bg-st-operating',
  delay: 'bg-st-delay',
  standby: 'bg-st-standby',
  breakdown: 'bg-st-breakdown',
  maintenance: 'bg-st-breakdown',
  offline: 'bg-st-offline',
}

/** Nada warna lencana (`Badge`), cuma dari token status yang ada. */
export type Tone =
  | 'operating'
  | 'delay'
  | 'standby'
  | 'breakdown'
  | 'offline'
  | 'serious'
  | 'info'
  | 'neutral'

export const STATUS_TONE: Record<UnitStatus, Tone> = {
  operating: 'operating',
  delay: 'delay',
  standby: 'standby',
  breakdown: 'breakdown',
  maintenance: 'breakdown',
  offline: 'offline',
}

/** Warna tahap breakdown: merah, oranye, kuning, biru, hijau (lencana kolom, kartu, dan tab unit). */
export const BREAKDOWN_TONE: Record<string, Tone> = {
  reported: 'breakdown',
  acknowledged: 'serious',
  mechanic_dispatched: 'delay',
  in_repair: 'info',
  resolved: 'operating',
}

export const ALERT_TONE: Record<AlertLite['status'], Tone> = {
  open: 'breakdown',
  acknowledged: 'serious',
  in_progress: 'delay',
  resolved: 'operating',
  dismissed: 'neutral',
}

export const STATUS_ORDER: UnitStatus[] = [
  'operating',
  'delay',
  'standby',
  'breakdown',
  'maintenance',
  'offline',
]

export const ACTIVITY_LABEL: Record<UnitActivity, string> = localized(
  localized(
    localized({
      loading: 'Loading',
      hauling: 'Travel load',
      dumping: 'Dumping',
      returning: 'Travel empty',
      queue_load: 'Queue loading',
      queue_dump: 'Queue dump',
      spotting: 'Manuver',
      travel: 'Jalan',
      idle: 'Diam',
      working: 'Bekerja',
      parked: 'Parkir',
    }),
  ),
)

/** Status laporan breakdown (tabel breakdown, riwayat unit). */
export const BREAKDOWN_STATUS: Record<string, string> = localized({
  reported: 'Dilaporkan',
  acknowledged: 'Diterima',
  mechanic_dispatched: 'Mekanik berangkat',
  in_repair: 'Dalam perbaikan',
  resolved: 'Selesai',
})

/** Tingkat alert kelelahan operator. */
export const FATIGUE_LEVEL: Record<'warning' | 'critical', string> = localized(
  localized(localized({ warning: 'Tanda lelah', critical: 'Mengantuk' })),
)

/** Status penanganan alert. */
export const ALERT_STATUS: Record<AlertLite['status'], string> = localized(
  localized(
    localized({
      open: 'Baru',
      acknowledged: 'Diterima',
      in_progress: 'Ditangani',
      resolved: 'Selesai',
      dismissed: 'Diabaikan',
    }),
  ),
)

/** Alasan ritase perlu dicek (`cycle.suspect_reason`): tabel Produksi dan Laporan Ritase. */
export const SUSPECT_REASON: Record<string, string> = localized({
  load_without_dump: 'Muat tanpa buang',
  dump_without_load: 'Buang tanpa muat',
  dwell_too_short: 'Durasi muat/buang terlalu singkat',
  cycle_too_long: 'Siklus lebih dari 120 menit',
  voided: 'Tidak dihitung oleh control room',
  shift_closed: 'Datang setelah shift ditutup',
  duplicate: 'Sudah ditambah control room',
})

/** Status tindakan perbaikan. */
export const ACTION_STATUS: Record<'open' | 'in_progress' | 'done', string> = localized({
  open: 'Terbuka',
  in_progress: 'Dikerjakan',
  done: 'Selesai',
})

/** Tindak lanjut overspeed (`overspeed_event.status`): halaman Safety dan Laporan Overspeed. */
export const OVERSPEED_STATUS: Record<string, string> = localized({
  new: 'Baru',
  acknowledged: 'Diterima',
  coached: 'Sudah dibina',
  closed: 'Ditutup',
})

/** Label tampil untuk kode enum: kode yang belum ada di peta tampil apa adanya (lebih baik dari kosong). */
export const labelOf = (map: Record<string, string>, code: string | null | undefined): string | null =>
  code == null ? null : (map[code] ?? code)

export const CLASS_LABEL: Record<string, string> = localized({
  dump_truck: 'Dump truck',
  excavator: 'Excavator',
  dozer: 'Dozer',
  grader: 'Grader',
  water_truck: 'Water truck',
  fuel_truck: 'Fuel truck',
  light_vehicle: 'Light vehicle',
  adt: 'ADT',
  wheel_loader: 'Wheel loader',
  compactor: 'Compactor',
  tower_light: 'Tower light',
  genset: 'Genset',
  manhaul: 'Manhaul',
  support: 'Unit support',
} satisfies Record<UnitClass, string>)

export const ALERT_TYPE_LABEL: Record<AlertType, string> = localized(
  localized(
    localized({
      breakdown: 'Breakdown',
      overspeed: 'Overspeed',
      fuel_anomaly: 'Anomali Fuel',
      geofence_violation: 'Area terlarang',
      idle: 'Idle',
      offline: 'Sinyal hilang',
      dispatch_suggestion: 'Saran dispatch',
      hm_missing: 'HM akhir belum diisi',
      fatigue: 'Fatigue operator',
      fit_to_work: 'Operator belum fit',
      left_dump_loaded: 'Keluar area buang bermuatan',
      standby_moving: 'Bergerak saat Standby',
      system: 'Sistem',
    }),
  ),
)
