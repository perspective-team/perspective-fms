import { describe, expect, it } from 'vitest'
import { CHANNELS, channelsFor, KEYS } from './channels'
import { opsEventSchema, simCommandSchema } from './events'
import { telemetryV1Schema } from './telemetry'

describe('channels', () => {
  it('nama dinamis', () => {
    expect(CHANNELS.uiUnit('DT-204')).toBe('ui:unit:DT-204')
    expect(KEYS.liveUnit('DT-204')).toBe('live:unit:DT-204')
  })

  it('channel per site', () => {
    expect(channelsFor('mbma').uiEvents).toBe('mbma:ui:events')
    expect(channelsFor('wbn').uiUnit('DT-01')).toBe('wbn:ui:unit:DT-01')
    expect(channelsFor('wbn').simCommand).toBe('wbn:cmd:sim')
    expect(channelsFor('wbn').workerCommand).toBe('wbn:cmd:worker')
    expect(() => channelsFor('')).toThrow()
  })
})

describe('skema pesan', () => {
  it('telemetri valid & tidak valid', () => {
    const ok = {
      v: 1,
      source: 'sim',
      deviceId: '864361803373219',
      unitId: 'DT-101',
      ts: '2026-11-05T02:42:00.000Z',
      lat: -0.62,
      lon: 116.85,
      speedKmh: 32,
      headingDeg: 90,
      gpsFix: 'ok',
      ignition: true,
    }
    expect(telemetryV1Schema.safeParse(ok).success).toBe(true)
    expect(telemetryV1Schema.safeParse({ ...ok, lat: 200 }).success).toBe(false)
    expect(telemetryV1Schema.safeParse({ ...ok, v: 2 }).success).toBe(false)
    // sensor level tangki opsional (alat lama tanpa sensor tetap valid), tidak boleh negatif
    expect(telemetryV1Schema.safeParse({ ...ok, fuelLevelL: 248.5 }).success).toBe(true)
    expect(telemetryV1Schema.safeParse({ ...ok, fuelLevelL: -1 }).success).toBe(false)
  })

  it('event & perintah', () => {
    expect(
      opsEventSchema.safeParse({ type: 'demo_reset', ts: '2026-11-05T02:42:00Z', actor: 'admin' }).success,
    ).toBe(true)
    expect(simCommandSchema.safeParse({ cmd: 'set_speed', speed: 10 }).success).toBe(true)
    expect(simCommandSchema.safeParse({ cmd: 'set_speed', speed: 1000 }).success).toBe(false)
  })
})
