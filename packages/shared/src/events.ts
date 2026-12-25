import { z } from 'zod'
import { ORDER_KINDS, UNIT_STATUSES, WEATHER_CONDITIONS } from './domain-enums'

/**
 * Event operasional (stream `evt:ops`) yang dikirim web saat ada aksi manusia.
 * Worker mengonsumsi ini untuk memperbarui status turunan. Lihat docs/04-architecture.md bagian 4.2.
 */
const base = {
  ts: z.iso.datetime({ offset: true }),
  actor: z.string().min(1),
}

export const opsEventSchema = z.discriminatedUnion('type', [
  z.object({
    ...base,
    type: z.literal('status_set'),
    unitId: z.string(),
    status: z.enum(UNIT_STATUSES),
    reasonCode: z.string().nullable(),
    source: z.enum(['tablet', 'dispatcher']),
    /** pembeda perubahan yang sama di jam simulasi yang dijeda (Standby, Operasi, lalu Standby lagi) */
    eventId: z.string().optional(),
    /** kiriman tertunda tablet: diabaikan worker kalau control room sudah mengubah status sesudah `ts` */
    queued: z.boolean().optional(),
  }),
  /**
   * Breakdown dilaporkan. Dari web (tablet/dispatcher) baris DB sudah dibuat, jadi bawa `breakdownId`.
   * Dari operator tiruan simulator belum ada baris: worker yang membuat (source tetap 'tablet').
   */
  z.object({
    ...base,
    type: z.literal('breakdown_reported'),
    unitId: z.string(),
    breakdownId: z.number().int().nullable(),
    categoryCode: z.string(),
    note: z.string().max(500).nullable().default(null),
    lon: z.number().nullable().default(null),
    lat: z.number().nullable().default(null),
  }),
  z.object({
    ...base,
    type: z.literal('breakdown_updated'),
    unitId: z.string(),
    /** null = breakdown terbuka terakhir unit ini */
    breakdownId: z.number().int().nullable(),
    status: z.enum(['reported', 'acknowledged', 'mechanic_dispatched', 'in_repair', 'resolved']),
  }),
  z.object({ ...base, type: z.literal('order_created'), unitId: z.string(), orderId: z.number().int() }),
  z.object({ ...base, type: z.literal('order_acked'), unitId: z.string(), orderId: z.number().int() }),
  /** perintah dibatalkan dispatcher (Batalkan di detail unit): worker membuang pantauan next_dump/next_load */
  z.object({ ...base, type: z.literal('order_cancelled'), unitId: z.string(), orderId: z.number().int() }),
  z.object({
    ...base,
    type: z.literal('fleet_assigned'),
    unitId: z.string(),
    fleetId: z.string().nullable(),
  }),
  z.object({ ...base, type: z.literal('geofence_changed'), geofenceId: z.string() }),
  z.object({ ...base, type: z.literal('rules_changed') }),
  /** Catatan isi BBM dari fuelman (di dunia nyata diinput manusia). Worker yang merekonsiliasi. */
  z.object({
    ...base,
    type: z.literal('refuel_recorded'),
    unitId: z.string(),
    liters: z.number().positive().max(5000),
    source: z.string(),
    fuelman: z.string().nullable().default(null),
    hm: z.number().nullable().default(null),
    lon: z.number().nullable().default(null),
    lat: z.number().nullable().default(null),
  }),
  z.object({ ...base, type: z.literal('weather_changed'), condition: z.enum(WEATHER_CONDITIONS) }),
  z.object({ ...base, type: z.literal('demo_reset') }),
  /** minta worker mengevaluasi saran dispatch sekarang (SCN-05) */
  z.object({ ...base, type: z.literal('suggestion_evaluate') }),
  /** fleet diaktifkan / dinonaktifkan (worker memuat ulang konteks fleet) */
  z.object({ ...base, type: z.literal('fleet_changed'), fleetId: z.string(), active: z.boolean() }),
  /** operator login/logout di tablet (operatorId null = logout) */
  z.object({
    ...base,
    type: z.literal('operator_session'),
    unitId: z.string(),
    operatorId: z.string().nullable(),
    sessionId: z.number().int().nullable(),
    /** true = sesi ditutup tapi unit ditahan tanpa operator (menunggu operator berikutnya) */
    hold: z.boolean().optional(),
  }),
  /** operator simulasi login/logout (data yang di dunia nyata diinput manusia); worker menulis sesi `source = 'sim'` */
  z.object({
    ...base,
    type: z.literal('sim_operator_session'),
    unitId: z.string(),
    operatorId: z.string(),
    action: z.enum(['login', 'logout']),
  }),
  /** HM akhir sesi sebelumnya terisi (dari P2H operator berikutnya), worker menutup alert hm_missing */
  z.object({
    ...base,
    type: z.literal('session_hm_filled'),
    unitId: z.string(),
    sessionId: z.number().int(),
  }),
  /** jadwal shift disimpan/dibatalkan, worker memuat ulang dari DB lalu menulis `KEYS.shiftSchedule` */
  z.object({ ...base, type: z.literal('shift_schedule_changed') }),
  /** material ditambah/diubah/dihapus di Master Data, worker memuat ulang material + payload per model */
  z.object({ ...base, type: z.literal('materials_changed'), code: z.string() }),
  /** unit ditambah/diubah/dihapus di Master Data, worker memuat ulang daftar unit (unit baru langsung terlacak) */
  z.object({ ...base, type: z.literal('units_changed'), unitId: z.string() }),
  /** ritase dikoreksi dispatcher, worker menghitung ulang ritase shift berjalan dari DB */
  z.object({ ...base, type: z.literal('cycles_corrected') }),
  /** jalan digambar/dipecah/diubah di Site Editor, worker memuat ulang jalan + locator dari DB */
  z.object({ ...base, type: z.literal('road_changed'), segmentIds: z.array(z.string()) }),
])

export type OpsEvent = z.infer<typeof opsEventSchema>
export type OpsEventType = OpsEvent['type']

/** Perintah ke simulator (pub/sub `cmd:sim`). Lihat docs/04-architecture.md bagian 4.3. */
export const simCommandSchema = z.discriminatedUnion('cmd', [
  z.object({ cmd: z.literal('set_speed'), speed: z.number().min(0.25).max(60) }),
  z.object({ cmd: z.literal('pause') }),
  z.object({ cmd: z.literal('resume') }),
  z.object({ cmd: z.literal('assign_fleet'), unitId: z.string(), fleetId: z.string().nullable() }),
  /** ke node jaringan jalan, atau ke titik bebas (lon/lat, mis. lokasi breakdown) */
  z.object({
    cmd: z.literal('go_to'),
    unitId: z.string(),
    nodeId: z.string().optional(),
    lon: z.number().optional(),
    lat: z.number().optional(),
    /** breakdown yang dituju mekanik: saat tiba, mekanik melapor "dalam perbaikan" */
    breakdownId: z.number().int().optional(),
    onArrive: z.enum(['standby', 'resume', 'refuel', 'repair']).default('standby'),
  }),
  z.object({
    cmd: z.literal('set_status'),
    unitId: z.string(),
    status: z.enum(UNIT_STATUSES),
    reasonCode: z.string().nullable(),
  }),
  z.object({ cmd: z.literal('breakdown'), unitId: z.string(), categoryCode: z.string() }),
  z.object({ cmd: z.literal('repair'), unitId: z.string() }),
  /**
   * Perintah dispatch untuk unit. Unit tanpa tablet asli: operator tiruan menerima otomatis lalu menjalankan.
   * `execute: true` = perintah sudah diterima di tablet asli, langsung jalankan.
   */
  z.object({
    cmd: z.literal('order'),
    unitId: z.string(),
    kind: z.enum(ORDER_KINDS),
    orderId: z.number().int(),
    fleetId: z.string().nullable().optional(),
    nodeId: z.string().optional(),
    lon: z.number().optional(),
    lat: z.number().optional(),
    reasonCode: z.string().nullable().optional(),
    /** follow_route: rute dari editor (asal = `fromNode`, tujuan = `nodeId`) */
    fromNode: z.string().optional(),
    edges: z.array(z.object({ edge: z.string(), dir: z.enum(['forward', 'reverse']) })).optional(),
    /** next_dump/dump_now: simpul jalan area buang tujuan */
    dumpNode: z.string().optional(),
    execute: z.boolean().default(false),
  }),
  /** perintah dibatalkan dispatcher: operator tiruan melupakan next_dump/next_load yang belum jalan */
  z.object({ cmd: z.literal('cancel_order'), unitId: z.string(), orderId: z.number().int() }),
  z.object({ cmd: z.literal('run_scenario'), scenarioId: z.string() }),
  z.object({ cmd: z.literal('weather'), condition: z.enum(WEATHER_CONDITIONS) }),
  z.object({ cmd: z.literal('reset') }),
  /** fleet diaktifkan / dinonaktifkan (excavator mulai kerja / standby) */
  z.object({ cmd: z.literal('fleet_active'), fleetId: z.string(), active: z.boolean() }),
  /** unit dipegang tablet asli (operator tiruan berhenti mengambil aksi) */
  z.object({
    cmd: z.literal('tablet'),
    unitId: z.string(),
    attached: z.boolean(),
    /** true = tablet lepas tapi unit ditahan tanpa operator (tidak diambil alih operator tiruan) */
    hold: z.boolean().optional(),
  }),
  /** sinyal unit hilang N detik, data ditahan lalu dikirim belakangan (SCN-08) */
  z.object({ cmd: z.literal('offline'), unitId: z.string(), seconds: z.number().int().min(5).max(3600) }),
  /** jadwal shift berubah: sinyal saja, isinya dibaca dari `KEYS.shiftSchedule` */
  z.object({ cmd: z.literal('shift_schedule') }),
  /** fleet berubah (Setting fleet / pengganti): simulator memuat ulang fleet dari database */
  z.object({ cmd: z.literal('fleets_changed') }),
  /** jaringan jalan berubah (Site Editor): simulator memuat ulang graf + rute dari database */
  z.object({ cmd: z.literal('roads_changed') }),
  /** profil site diganti (worker seed ulang): simulator berhenti, Docker menyalakan lagi dengan peta baru */
  z.object({ cmd: z.literal('site_profile_reload') }),
])

export type SimCommand = z.infer<typeof simCommandSchema>
