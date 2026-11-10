import { describe, expect, it } from 'vitest'
import { KEYS } from './channels'
import { ALERT_TYPES } from './domain-enums'
import { opsEventSchema, simCommandSchema } from './events'
import { parseTabletSeen, sessionSummarySchema } from './session'

const ts = '2026-11-07T02:42:00Z'

describe('sessionSummarySchema', () => {
  const contoh = {
    workSeconds: 41400,
    statusSeconds: { operating: 30000, standby: 6000, delay: 4000, breakdown: 1400 },
    cycles: 23,
    production: [{ material: 'OB', qty: 1035, unit: 'BCM' }],
    unitKind: 'hauler',
    hmStart: 15780.2,
    hmEnd: 15791.9,
  }

  it('contoh spec lolos', () => {
    expect(sessionSummarySchema.parse(contoh)).toEqual(contoh)
  })

  it('unit support: cycles dan production null, HM boleh null', () => {
    const support = {
      ...contoh,
      unitKind: 'support',
      cycles: null,
      production: null,
      hmStart: null,
      hmEnd: null,
    }
    expect(sessionSummarySchema.safeParse(support).success).toBe(true)
  })

  it('menolak status tidak dikenal dan unitKind tidak dikenal', () => {
    expect(sessionSummarySchema.safeParse({ ...contoh, statusSeconds: { terbang: 1 } }).success).toBe(false)
    expect(sessionSummarySchema.safeParse({ ...contoh, unitKind: 'pesawat' }).success).toBe(false)
  })
})

describe('event operator_session dan session_hm_filled', () => {
  const sesi = { type: 'operator_session', ts, actor: 'system', unitId: 'DT-101' }

  it('hold: true lolos', () => {
    const r = opsEventSchema.safeParse({ ...sesi, operatorId: null, sessionId: null, hold: true })
    expect(r.success).toBe(true)
    if (r.success && r.data.type === 'operator_session') expect(r.data.hold).toBe(true)
  })

  it('event lama tanpa hold tetap lolos', () => {
    const r = opsEventSchema.safeParse({ ...sesi, operatorId: 'OP-01', sessionId: 7 })
    expect(r.success).toBe(true)
    if (r.success && r.data.type === 'operator_session') expect(r.data.hold).toBeUndefined()
  })

  it('session_hm_filled', () => {
    expect(
      opsEventSchema.safeParse({
        type: 'session_hm_filled',
        ts,
        actor: 'OP-01',
        unitId: 'DT-101',
        sessionId: 7,
      }).success,
    ).toBe(true)
    expect(
      opsEventSchema.safeParse({ type: 'session_hm_filled', ts, actor: 'OP-01', unitId: 'DT-101' }).success,
    ).toBe(false)
  })
})

describe('event sim_operator_session', () => {
  const ev = {
    type: 'sim_operator_session',
    ts,
    actor: 'sim_operator',
    unitId: 'DT-101',
    operatorId: 'OPR-1001',
  }

  it('login dan logout lolos', () => {
    expect(opsEventSchema.safeParse({ ...ev, action: 'login' }).success).toBe(true)
    expect(opsEventSchema.safeParse({ ...ev, action: 'logout' }).success).toBe(true)
  })

  it('action lain dan tanpa operatorId ditolak', () => {
    expect(opsEventSchema.safeParse({ ...ev, action: 'pause' }).success).toBe(false)
    const { operatorId: _o, ...tanpa } = ev
    expect(opsEventSchema.safeParse({ ...tanpa, action: 'login' }).success).toBe(false)
  })
})

describe('parseTabletSeen', () => {
  it('JSON wall + sim jadi wallMs dan sim (Date)', () => {
    expect(parseTabletSeen(JSON.stringify({ wall: 1_700_000_000_000, sim: 1_600_000_000_000 }))).toEqual({
      wallMs: 1_700_000_000_000,
      sim: new Date(1_600_000_000_000),
    })
  })

  it('null untuk kosong, format lama (angka polos), rusak, dan tidak lengkap', () => {
    expect(parseTabletSeen(null)).toBeNull()
    expect(parseTabletSeen('1700000000000')).toBeNull()
    expect(parseTabletSeen('bukan angka')).toBeNull()
    expect(parseTabletSeen('null')).toBeNull()
    expect(parseTabletSeen(JSON.stringify({ wall: 1 }))).toBeNull()
    expect(parseTabletSeen(JSON.stringify({ wall: 'a', sim: 2 }))).toBeNull()
    expect(parseTabletSeen('{"wall":1e999,"sim":2}')).toBeNull()
  })
})

describe('perintah tablet dan key Redis', () => {
  it('cmd tablet dengan dan tanpa hold', () => {
    expect(
      simCommandSchema.safeParse({ cmd: 'tablet', unitId: 'DT-101', attached: false, hold: true }).success,
    ).toBe(true)
    expect(simCommandSchema.safeParse({ cmd: 'tablet', unitId: 'DT-101', attached: true }).success).toBe(true)
  })

  it('KEYS.tabletSeen', () => {
    expect(KEYS.tabletSeen(42)).toBe('tablet:seen:42')
  })

  it('ALERT_TYPES memuat hm_missing', () => {
    expect(ALERT_TYPES).toContain('hm_missing')
  })
})
