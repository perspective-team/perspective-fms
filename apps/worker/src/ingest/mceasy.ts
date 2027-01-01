/**
 * Webhook McEasy (GPS kendaraan): cek signature dan ubah event lokasi jadi titik GPS. Murni, tanpa IO.
 * Format: docs.mceasy.com/guide/webhook/overview dan /events. Contoh asli: kiriman 22 sampai 28 Des 2026.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import type { TelemetryV1 } from '@fms/shared'
import { z } from 'zod'

export type Headers = Record<string, string | string[] | undefined>

const SIGNATURE_PREFIX = 'v1.0:'
const header = (h: Headers, name: string) => {
  const v = h[`x-mceasywebhook-${name}`]
  return typeof v === 'string' ? v.trim() : ''
}

/**
 * Signature = base64 HMAC-SHA256 atas `<waktu>|><nomor event>|><data JSON>`. Dokumentasi McEasy tidak tegas soal
 * bentuk kunci, spasi pemisah, dan isi "data", jadi semua kemungkinan dicoba. Semuanya butuh secret yang benar.
 */
export function verifySignature(headers: Headers, rawBody: string, secret: string): boolean {
  const given = header(headers, 'signature')
  const time = header(headers, 'timestamp')
  const event = header(headers, 'event')
  if (!secret || !given.startsWith(SIGNATURE_PREFIX)) return false
  const signature = Buffer.from(given.slice(SIGNATURE_PREFIX.length))
  let body: { event?: { data?: unknown } } | null
  try {
    body = JSON.parse(rawBody)
  } catch {
    return false
  }
  const datas = [rawBody, JSON.stringify(body?.event), JSON.stringify(body?.event?.data)]
  const keys = [Buffer.from(secret)]
  // cuma base64 utuh: secret lain yang di-decode bisa jadi kunci pendek yang gampang ditebak
  if (secret.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(secret))
    keys.push(Buffer.from(secret, 'base64'))
  for (const key of keys)
    for (const sep of ['|>', ' |> '])
      for (const data of datas) {
        if (data === undefined) continue
        const expected = Buffer.from(
          createHmac('sha256', key).update([time, event, data].join(sep)).digest('base64'),
        )
        if (expected.length === signature.length && timingSafeEqual(expected, signature)) return true
      }
  return false
}

/** "2026-12-22 01:13:12 +0000" jadi ISO. */
const mceasyTime = z
  .string()
  .regex(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d [+-]\d{4}$/)
  .transform((s, ctx) => {
    const [date, time, offset = ''] = s.split(' ')
    const t = new Date(`${date}T${time}${offset.slice(0, 3)}:${offset.slice(3)}`)
    if (!Number.isNaN(t.getTime())) return t.toISOString()
    ctx.addIssue({ code: 'custom', message: 'waktu tidak sah' })
    return z.NEVER
  })

const locationSchema = z.object({
  imei: z.string().trim().min(1),
  license_plate: z.string().trim().nullish(),
  hull_no: z.string().trim().nullish(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  speed: z.number().min(0).max(250),
  direction: z.number().min(0).max(360),
  engine_on: z.boolean(),
  last_packet: mceasyTime,
})

/** Titik GPS sebelum unit FMS-nya diketahui. */
export type GpsPoint = {
  imei: string
  /** kode yang dicocokkan ke unit FMS kalau IMEI belum terdaftar: nomor lambung, lalu plat nomor */
  codes: string[]
  data: Omit<TelemetryV1, 'unitId'>
}

const LOCATION_EVENTS = ['DVC-DU1/L1', 'DVC-DU/L1']

/** `ignored` = event selain lokasi (mis. alarm geofence, FMS menghitung geofence sendiri). `invalid` = isinya tidak lengkap. */
export function parseLocation(rawBody: string): GpsPoint | 'ignored' | 'invalid' {
  let body: { event_code?: unknown; event_id?: unknown; event?: { data?: unknown } } | null
  try {
    body = JSON.parse(rawBody)
  } catch {
    return 'invalid'
  }
  if (!body || typeof body !== 'object') return 'invalid'
  if (!LOCATION_EVENTS.includes(String(body.event_code)) && body.event_id !== 1) return 'ignored'
  const p = locationSchema.safeParse(body.event?.data)
  if (!p.success) return 'invalid'
  const d = p.data
  return {
    imei: d.imei,
    codes: [d.hull_no, d.license_plate].flatMap((c) => (c ? [c.toUpperCase()] : [])),
    data: {
      v: 1,
      source: 'gps',
      deviceId: d.imei,
      ts: d.last_packet,
      lat: d.latitude,
      lon: d.longitude,
      speedKmh: d.speed,
      headingDeg: d.direction,
      // McEasy tidak mengirim kualitas sinyal. Posisi 0,0 = alat belum dapat GPS
      gpsFix: d.latitude === 0 && d.longitude === 0 ? 'none' : 'ok',
      ignition: d.engine_on,
    },
  }
}
