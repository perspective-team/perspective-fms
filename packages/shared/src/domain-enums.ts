/**
 * Pilihan warna way point di Site Editor: nama token, bukan hex, supaya ikut tema dan aturan
 * "warna cuma lewat token". Palet grafik dipakai karena sudah lolos tes buta warna dan tidak
 * bertabrakan arti dengan warna status unit. `gf-waypoint` = bawaan.
 */
export const WAYPOINT_COLORS = [
  'gf-waypoint',
  'chart-1',
  'chart-2',
  'chart-3',
  'chart-4',
  'chart-5',
  'chart-6',
] as const
export type WaypointColor = (typeof WAYPOINT_COLORS)[number]

export const UNIT_STATUSES = ['operating', 'delay', 'standby', 'breakdown', 'maintenance', 'offline'] as const
export type UnitStatus = (typeof UNIT_STATUSES)[number]

export const UNIT_ACTIVITIES = [
  'loading',
  'hauling',
  'dumping',
  'returning',
  'queue_load',
  'queue_dump',
  'spotting',
  'travel',
  'idle',
  'working',
  'parked',
] as const
export type UnitActivity = (typeof UNIT_ACTIVITIES)[number]

export const UNIT_CLASSES = [
  'dump_truck',
  'excavator',
  'dozer',
  'grader',
  'water_truck',
  'fuel_truck',
  'light_vehicle',
  // profil nikel (migration 20261201000000_nickel_profile): ADT hauler, unit pendukung & alat diam
  'adt',
  'wheel_loader',
  'compactor',
  'tower_light',
  'genset',
  'manhaul',
  'support',
] as const
export type UnitClass = (typeof UNIT_CLASSES)[number]

/** Kelas pengangkut material (ritase, fleet, dispatch): dump truck batubara dan ADT nikel. */
export const HAULER_CLASSES: readonly UnitClass[] = ['dump_truck', 'adt']
/** Kelas alat muat fleet: excavator dan wheel loader. */
export const LOADER_CLASSES: readonly UnitClass[] = ['excavator', 'wheel_loader']
export const isHauler = (cls: string | null | undefined): boolean =>
  cls != null && (HAULER_CLASSES as readonly string[]).includes(cls)
export const isLoader = (cls: string | null | undefined): boolean =>
  cls != null && (LOADER_CLASSES as readonly string[]).includes(cls)

/**
 * Pola kode unit semua profil: batubara `DT-101`, `EX-01`; nikel WBN memakai kode asli klien dengan spasi
 * (`ADT 108`, `EXC 3012`, `LV SANY X97`, `TL 31B`, `COMPRESSOR 16`). Huruf besar/angka, dipisah satu spasi atau strip.
 * Di URL selalu lewat `encodeURIComponent`.
 */
export const UNIT_ID_RE = /^[A-Z0-9]{1,10}(?:[ -][A-Z0-9]{1,8}){1,3}$/
/** Kode operator: batubara `OPR-0001`, nikel per site `OPR-W0001` (WBN) / `OPR-M0001` (MBMA), staf `STF-01`. */
export const OPERATOR_ID_RE = /^(?:OPR-[A-Z]?\d{4}|STF-\d{2})$/

export const BUILTIN_ROLES = [
  'dispatcher',
  'safety',
  'manager',
  'maintenance',
  'admin',
  'central_admin',
  'developer',
  'owner',
] as const
export type BuiltinRole = (typeof BUILTIN_ROLES)[number]
/** Id baris `core.role`: role bawaan atau role buatan sendiri. */
export type RoleId = string

export const SHIFT_CODES = ['DS', 'NS'] as const
export type ShiftCode = (typeof SHIFT_CODES)[number]

export const SESSION_END_REASONS = ['shift_end', 'replaced', 'timeout', 'logout', 'repaired'] as const
export type SessionEndReason = (typeof SESSION_END_REASONS)[number]

/** Asal sesi operator: login tablet asli, operator simulasi (ditulis worker), atau histori impor (seed). */
export const SESSION_SOURCES = ['tablet', 'sim', 'import'] as const
export type SessionSource = (typeof SESSION_SOURCES)[number]

export const ATTENDANCE_STATUSES = ['on_time', 'late', 'not_yet', 'absent', 'off_schedule'] as const
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number]

export const ATTENDANCE_TAGS = ['moved', 'substitute', 'off_schedule'] as const
export type AttendanceTag = (typeof ATTENDANCE_TAGS)[number]

export const ALERT_TYPES = [
  'breakdown',
  'overspeed',
  'fuel_anomaly',
  'geofence_violation',
  'idle',
  'offline',
  'dispatch_suggestion',
  'hm_missing',
  'fatigue',
  /** form bugar selamat di tablet dijawab berisiko (tidur kurang, obat, masalah, belum siap) */
  'fit_to_work',
  /** truk bermuatan masuk area buang lalu keluar sebelum selesai buang (C-2) */
  'left_dump_loaded',
  /** unit bergerak padahal Standby diset control room */
  'standby_moving',
  'system',
] as const
export type AlertType = (typeof ALERT_TYPES)[number]

export const ALERT_SEVERITIES = ['info', 'warning', 'critical'] as const
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number]

/** Kelompok hauling site (MBMA): internal = pit ke titik antara, eksternal = titik antara ke pabrik. */
export const HAUL_GROUPS = ['internal', 'external'] as const
export type HaulGroup = (typeof HAUL_GROUPS)[number]

export const WEATHER_CONDITIONS = ['cerah', 'berawan', 'hujan_ringan', 'hujan_lebat', 'kabut'] as const
export type WeatherCondition = (typeof WEATHER_CONDITIONS)[number]

export const ORDER_KINDS = [
  'assign_fleet',
  'go_to',
  'follow_route',
  'standby',
  'resume',
  'go_to_workshop',
  'refuel',
  // Assign di detail unit (dump truck): next_* berlaku di muat/buang berikutnya, *_now langsung
  'next_dump',
  'next_load',
  'load_now',
  'dump_now',
] as const
export type OrderKind = (typeof ORDER_KINDS)[number]

/** Pilihan dialog Assign di detail unit (urutan tampil). */
export const UNIT_ASSIGN_KINDS = ['next_dump', 'next_load', 'load_now', 'dump_now'] as const
export type UnitAssignKind = (typeof UNIT_ASSIGN_KINDS)[number]
