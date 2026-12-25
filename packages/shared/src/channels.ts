/**
 * Semua nama stream, channel pub/sub, dan key Redis. Jangan tulis nama ini di tempat lain.
 * Lihat docs/04-architecture.md bagian 5.
 */
export const STREAMS = {
  telemetryRaw: 'tlm:raw',
  ops: 'evt:ops',
  /** antrean konversi peta dasar (GeoPDF/GeoTIFF jadi tile), lihat `mapconvJobSchema` */
  mapconvJobs: 'mapconv:jobs',
} as const

/**
 * Jaring pengaman produsen saja: worker memangkas stream sampai id yang sudah di-ACK (XTRIM MINID).
 * Telemetri sekitar 320 byte per entri, 500k sekitar 160 MB (Redis 512 MB), sekitar 28 menit worker mati di 300 unit.
 */
export const STREAM_MAXLEN = {
  telemetryRaw: 500_000,
  ops: 200_000,
  mapconvJobs: 1000,
} as const

export const CONSUMER_GROUPS = {
  worker: 'worker',
  mapconv: 'mapconv',
} as const

const CHANNELS_SHAPE = {
  simCommand: 'cmd:sim',
  /** perintah ke worker (ganti profil site = seed ulang), lihat `workerCommandSchema` */
  workerCommand: 'cmd:worker',
  uiEvents: 'ui:events',
  uiUnit: (unitId: string) => `ui:unit:${unitId}`,
}

/** Channel pub/sub milik satu site: pub/sub Redis tidak terpisah per nomor database, jadi diberi awalan. */
export function channelsFor(siteId: string): typeof CHANNELS_SHAPE {
  if (!siteId) throw new Error('channelsFor: id site kosong')
  return {
    simCommand: `${siteId}:${CHANNELS_SHAPE.simCommand}`,
    workerCommand: `${siteId}:${CHANNELS_SHAPE.workerCommand}`,
    uiEvents: `${siteId}:${CHANNELS_SHAPE.uiEvents}`,
    uiUnit: (unitId: string) => `${siteId}:${CHANNELS_SHAPE.uiUnit(unitId)}`,
  }
}

export type SiteChannels = ReturnType<typeof channelsFor>

export const KEYS = {
  liveUnit: (unitId: string) => `live:unit:${unitId}`,
  liveSnapshot: 'live:snapshot',
  liveKpiShift: 'live:kpi:shift',
  simClock: 'sim:clock',
  /** snapshot state simulator supaya restart melanjutkan, bukan mulai ulang */
  simState: 'sim:state',
  /** posisi terakhir per unit yang diproses worker (dedupe & restart) */
  workerState: 'worker:state',
  /**
   * Terakhir tablet sesi ini aktif, JSON `{ "wall": epoch ms jam dinding, "sim": epoch ms jam site/simulasi }`
   * (TTL 86400 detik). `wall` untuk cek tablet sepi (worker timeout), `sim` untuk memotong jendela kerja sesi
   * yang waktunya (login_at/logout_at) memakai jam simulasi. Nilai lama berupa angka polos dianggap tidak ada.
   */
  tabletSeen: (sessionId: number) => `tablet:seen:${sessionId}`,
  /** jumlah PIN tablet salah per operator (TTL = jeda 30 detik, dihapus saat PIN benar) */
  tabletPinFails: (operatorId: string) => `tablet:pin_fail:${operatorId}`,
  /** operator yang dipilih control room untuk unit ini, menunggu login di tablet (TTL satu shift) */
  tabletExpected: (unitId: string) => `tablet:expected:${unitId}`,
  /** percobaan login salah per username dan per username + IP (nomor 0, TTL jendela rate limit) */
  loginAttempts: (username: string) => `rl:login:${username}`,
  loginAttemptsIp: (username: string, ip: string) => `rl:login:${username}:${ip}`,
  /** counter versi hak akses (`INCR` tiap simpan); web memuat ulang cache hak akses kalau berubah */
  accessVersion: 'access:version',
  /**
   * Salinan jadwal shift aktif, JSON `ShiftScheduleWire` lengkap (tanpa versi yang dibatalkan).
   * Ditulis web saat simpan/batal dan worker saat start; dibaca simulator (simulator tidak membaca DB).
   */
  shiftSchedule: 'shift:schedule',
  /** counter versi jadwal shift (`INCR` tiap simpan/batal/seed); web memuat ulang cache jadwal kalau berubah */
  shiftScheduleVersion: 'shift:schedule:version',
  /**
   * Status ganti profil site, JSON `SiteProfileJob`. Ditulis web (antri) dan worker (proses, hasil); dibaca
   * Pengaturan > Umum dan simulator (menunggu seed selesai sebelum memuat peta). Tidak dihapus seed.
   */
  siteProfileJob: 'site_profile:job',
} as const
