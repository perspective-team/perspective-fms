import { createHmac } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { type TelemetryV1, telemetryV1Schema } from '@fms/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ingestConfig } from './config'
import { parseLocation, verifySignature } from './mceasy'
import { createIngestServer, Ingest, WEBHOOK_PATH } from './server'
import { buildIndex, findUnit } from './units'

const SECRET = 'rahasia-tes'
// bentuk kiriman asli McEasy (22 Des 2026), identitas diganti
const LOCATION = {
  license_plate: 'B 1234 TES',
  hull_no: '',
  imei: '860000000000001',
  driver: 'TES',
  latitude: -6.2069387,
  longitude: 106.75586,
  speed: 12,
  direction: 86,
  engine_on: true,
  last_packet: '2026-12-22 01:13:12 +0000',
  last_receive: '2026-12-22 01:13:28 +0000',
  last_motion: '2026-12-22 01:13:12 +0000',
  motion_status: 'M',
}
const body = (data: object = {}, event: object = {}) =>
  JSON.stringify({
    company_id: 1,
    event_time: 1797902008567,
    event_id: 1,
    event_name: 'Location',
    event_type: 'Data Update',
    event_code: 'DVC-DU1/L1',
    event: { data: { ...LOCATION, ...data } },
    ...event,
  })
const sign = (raw: string, key: string | Buffer = SECRET, sep = '|>', data = raw) => ({
  'x-mceasywebhook-timestamp': '1797902008567',
  'x-mceasywebhook-event': '1',
  'x-mceasywebhook-signature': `v1.0:${createHmac('sha256', key).update(['1797902008567', '1', data].join(sep)).digest('base64')}`,
})
const unit = (unitId: string, imei: string | null, siteId = 'mbma', redisDb = 2) => ({
  unitId,
  imei,
  siteId,
  redisDb,
})

describe('signature', () => {
  it('menerima semua bentuk yang mungkin, menolak yang lain', () => {
    const raw = body()
    const data = JSON.stringify(JSON.parse(raw).event.data)
    expect(verifySignature(sign(raw), raw, SECRET)).toBe(true)
    expect(verifySignature(sign(raw, SECRET, ' |> ', data), raw, SECRET)).toBe(true)
    const b64 = Buffer.from('kunci').toString('base64')
    expect(verifySignature(sign(raw, 'kunci'), raw, b64)).toBe(true)

    expect(verifySignature(sign(raw, 'salah'), raw, SECRET)).toBe(false)
    expect(verifySignature(sign(raw), body({ speed: 13 }), SECRET)).toBe(false)
    expect(verifySignature({}, raw, SECRET)).toBe(false)
    expect(verifySignature(sign(raw, ''), raw, '')).toBe(false)
    // secret yang bukan base64 sama sekali tidak boleh jadi kunci kosong
    expect(verifySignature(sign(raw, ''), raw, '!!!!')).toBe(false)
  })
})

describe('event lokasi', () => {
  it('jadi telemetri yang diterima worker', () => {
    const p = parseLocation(body())
    if (typeof p === 'string') throw new Error(p)
    expect(p.codes).toEqual(['B 1234 TES'])
    expect(telemetryV1Schema.parse({ ...p.data, unitId: 'ADT 16' })).toEqual({
      v: 1,
      source: 'gps',
      deviceId: '860000000000001',
      unitId: 'ADT 16',
      ts: '2026-12-22T01:13:12.000Z',
      lat: -6.2069387,
      lon: 106.75586,
      speedKmh: 12,
      headingDeg: 86,
      gpsFix: 'ok',
      ignition: true,
    })
  })

  it('posisi 0,0 = tanpa GPS; event lain dilewati; isi rusak ditolak', () => {
    expect(parseLocation(body({ latitude: 0, longitude: 0 }))).toMatchObject({ data: { gpsFix: 'none' } })
    expect(parseLocation(body({}, { event_id: 5, event_code: 'DVC-A1/G1' }))).toBe('ignored')
    for (const bad of [{ imei: '' }, { speed: null }, { engine_on: undefined }, { last_packet: 'kemarin' }])
      expect(parseLocation(body(bad)), JSON.stringify(bad)).toBe('invalid')
    expect(parseLocation('{')).toBe('invalid')
    expect(parseLocation('null')).toBe('invalid')
  })
})

describe('pencocokan unit', () => {
  const point = (data: object = {}) => {
    const p = parseLocation(body(data))
    if (typeof p === 'string') throw new Error(p)
    return p
  }

  it('IMEI dulu, lalu nomor lambung, lalu plat nomor', () => {
    const plat = unit('B 1234 TES', null)
    const lambung = unit('ADT 16', null, 'wbn', 3)
    const imei = unit('DTS 481', LOCATION.imei)
    expect(findUnit(buildIndex([plat, lambung, imei]), point({ hull_no: 'ADT 16' }))).toMatchObject({
      unitId: 'DTS 481',
    })
    expect(findUnit(buildIndex([plat, lambung]), point({ hull_no: 'adt 16' }))).toMatchObject({
      unitId: 'ADT 16',
      redisDb: 3,
    })
    expect(findUnit(buildIndex([plat, lambung]), point())).toMatchObject({ unitId: 'B 1234 TES' })
    expect(findUnit(buildIndex([lambung]), point())).toBe('unknown')
  })

  it('IMEI yang sama di dua unit tidak ditebak', () => {
    const units = [unit('DTS 481', LOCATION.imei), unit('ADT 16', LOCATION.imei, 'wbn', 3)]
    expect(findUnit(buildIndex(units), point())).toBe('ambiguous')
  })
})

describe('penerima', () => {
  let close = () => {}
  afterEach(() => close())

  async function start(units = [unit('DTS 481', LOCATION.imei)], { enforce = true, token = '' } = {}) {
    const written: { redisDb: number; points: TelemetryV1[] }[] = []
    const write = vi.fn(async (redisDb: number, points: TelemetryV1[]) => {
      written.push({ redisDb, points })
    })
    const log = { info: vi.fn(), warn: vi.fn() }
    const ingest = new Ingest({ secret: SECRET, enforce, index: () => buildIndex(units), write, log })
    const server = createIngestServer(ingest, token)
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    close = () => server.close()
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const post = async (raw: string, headers: Record<string, string> = sign(raw)) =>
      (await fetch(`${base}${WEBHOOK_PATH}${token && `/${token}`}`, { method: 'POST', headers, body: raw }))
        .status
    return { base, post, ingest, written, write, log }
  }

  it('titik yang datang acak dikirim urut waktu ke Redis site pemiliknya', async () => {
    const other = '860000000000002'
    const t = await start([unit('DTS 481', LOCATION.imei), unit('ADT 16', other, 'wbn', 3)])
    for (const s of ['30', '10', '20'])
      expect(await t.post(body({ last_packet: `2026-12-22 01:13:${s} +0000` }))).toBe(200)
    expect(await t.post(body({ imei: other }))).toBe(200)
    await t.ingest.flush()
    const mbma = t.written.find((w) => w.redisDb === 2)
    expect(mbma?.points.map((p) => [p.unitId, p.ts.slice(17, 19)])).toEqual([
      ['DTS 481', '10'],
      ['DTS 481', '20'],
      ['DTS 481', '30'],
    ])
    expect(t.written.find((w) => w.redisDb === 3)?.points.map((p) => p.unitId)).toEqual(['ADT 16'])
  })

  it('isi yang membuat pemeriksaan error dijawab 400, proses tetap hidup', async () => {
    const t = await start([unit('DTS 481', LOCATION.imei)])
    const nested = '['.repeat(400_000) + ']'.repeat(400_000)
    expect(await t.post(`{"event":${nested}}`, { 'x-mceasywebhook-signature': 'v1.0:aaaa' })).toBe(400)
    expect(await t.post(body())).toBe(200)
  })

  it('tanpa signature ditolak, unit tak dikenal diperingatkan sekali dan tidak dikirim', async () => {
    const t = await start([])
    expect(await t.post(body(), {})).toBe(401)
    t.log.warn.mockClear()
    expect(await t.post(body())).toBe(200)
    expect(await t.post(body())).toBe(200)
    await t.ingest.flush()
    expect(t.write).not.toHaveBeenCalled()
    expect(t.log.warn).toHaveBeenCalledTimes(1)
  })

  it('mode log: tanpa signature tetap diterima dan dicatat, alamat tanpa token 404', async () => {
    const t = await start(undefined, { enforce: false, token: 'a'.repeat(32) })
    expect(await t.post(body(), {})).toBe(200)
    await t.ingest.flush()
    expect(t.written).toHaveLength(1)
    expect(t.log.warn).toHaveBeenCalledWith({ signature: 'tidak ada' }, expect.any(String))
    expect(t.log.info).not.toHaveBeenCalled()
    expect(await t.post(body())).toBe(200)
    expect(t.log.info).toHaveBeenCalledWith({ enforce: false }, 'signature McEasy cocok')
    expect((await fetch(`${t.base}${WEBHOOK_PATH}`, { method: 'POST', body: body() })).status).toBe(404)
  })

  it('gagal menulis: titik ditahan lalu dikirim lagi', async () => {
    const t = await start()
    t.write.mockRejectedValueOnce(new Error('mati'))
    await t.post(body())
    await t.ingest.flush()
    expect(t.ingest.pending).toBe(1)
    await t.ingest.flush()
    expect(t.ingest.pending).toBe(0)
    expect(t.written).toHaveLength(1)
  })

  it('health terbuka, alamat lain 404, body terlalu besar 413', async () => {
    const t = await start()
    expect((await fetch(`${t.base}/health`)).status).toBe(200)
    expect((await fetch(`${t.base}/events`)).status).toBe(404)
    expect(await t.post('x'.repeat(1024 * 1024 + 1), {})).toBe(413)
  })
})

it('setelan: bawaannya enforce, mode log wajib punya token', () => {
  const token = 'a'.repeat(32)
  expect(ingestConfig({ MCEASY_WEBHOOK_SECRET: 'x' } as never)).toEqual({
    secret: 'x',
    enforce: true,
    token: '',
    port: 3210,
  })
  expect(ingestConfig({ MCEASY_SIGNATURE_MODE: 'log', MCEASY_WEBHOOK_TOKEN: token } as never)).toMatchObject({
    enforce: false,
    token,
  })
  expect(() => ingestConfig({} as never)).toThrow(/MCEASY_WEBHOOK_SECRET/)
  expect(() => ingestConfig({ MCEASY_SIGNATURE_MODE: 'log' } as never)).toThrow(/MCEASY_WEBHOOK_TOKEN/)
  expect(() => ingestConfig({ MCEASY_WEBHOOK_SECRET: 'x', MCEASY_SIGNATURE_MODE: 'of' } as never)).toThrow()
  expect(() =>
    ingestConfig({ MCEASY_WEBHOOK_SECRET: 'x', MCEASY_WEBHOOK_TOKEN: 'pendek' } as never),
  ).toThrow()
})
