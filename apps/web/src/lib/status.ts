import type { UnitActivity, UnitStatus } from '@fms/shared'
import { localized } from '@/lib/i18n'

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

/** Kelas warna token per status (selalu dipakai bersama label/ikon, bukan warna saja). */
export const STATUS_DOT: Record<UnitStatus, string> = {
  operating: 'bg-st-operating',
  delay: 'bg-st-delay',
  standby: 'bg-st-standby',
  breakdown: 'bg-st-breakdown',
  maintenance: 'bg-st-breakdown',
  offline: 'bg-st-offline',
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
      loading: 'Muat',
      hauling: 'Angkut',
      dumping: 'Buang',
      returning: 'Kembali',
      queue_load: 'Antri muat',
      queue_dump: 'Antri buang',
      spotting: 'Manuver',
      travel: 'Jalan',
      idle: 'Diam',
      working: 'Bekerja',
      parked: 'Parkir',
    }),
  ),
)

export const CLASS_LABEL: Record<string, string> = {
  dump_truck: 'Dump truck',
  excavator: 'Excavator',
  dozer: 'Dozer',
  grader: 'Grader',
  water_truck: 'Water truck',
  fuel_truck: 'Fuel truck',
  light_vehicle: 'Light vehicle',
}
