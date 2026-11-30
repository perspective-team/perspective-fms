import type { ShiftCode } from '@fms/shared'
import { afterEach, describe, expect, it } from 'vitest'
import {
  currentShiftSchedule,
  INITIAL_SCHEDULE,
  ishomaWindowFor,
  plusDays,
  previousShiftIn,
  productionDayIn,
  productionDaysBetween,
  SCHEDULE_ORIGIN,
  type ShiftSchedule,
  scheduleFromWire,
  scheduleStatus,
  scheduleToWire,
  setShiftSchedule,
  shiftAt,
  shiftAtIn,
  shiftByDate,
  shiftByDateIn,
  shiftsBetween,
  siteDate,
  siteMinuteOfDay,
  trimSchedule,
} from './shift'
import { SA, SB, SC, SD, V0, vA, vB, vC, vD } from './shift-fixtures'

const d = (iso: string) => new Date(iso)
const iso = (x: Date) => x.toISOString()

afterEach(() => setShiftSchedule(INITIAL_SCHEDULE))

type Row = [string, ShiftSchedule, string, ShiftCode, string, string | null, string | null]

// [label, jadwal, at, kode, shiftDate, start (null = tidak dicek), end (null = tidak dicek)]
const ROWS: Row[] = [
  [
    'SA 1 ms sebelum transisi',
    SA,
    '2026-11-07T09:59:59.999Z',
    'DS',
    '2026-11-07',
    '2026-11-06T22:00:00.000Z',
    '2026-11-07T10:00:00.000Z',
  ],
  [
    'SA tepat mulai transisi',
    SA,
    '2026-11-07T10:00:00.000Z',
    'NS',
    '2026-11-07',
    '2026-11-07T10:00:00.000Z',
    '2026-11-07T23:00:00.000Z',
  ],
  [
    'SA 1 ms sesudah mulai transisi',
    SA,
    '2026-11-07T10:00:00.001Z',
    'NS',
    '2026-11-07',
    '2026-11-07T10:00:00.000Z',
    '2026-11-07T23:00:00.000Z',
  ],
  [
    'SA jam 06.00 lama tidak ganti',
    SA,
    '2026-11-07T22:00:00.000Z',
    'NS',
    '2026-11-07',
    '2026-11-07T10:00:00.000Z',
    '2026-11-07T23:00:00.000Z',
  ],
  [
    'SA 1 ms sebelum berlaku',
    SA,
    '2026-11-07T22:59:59.999Z',
    'NS',
    '2026-11-07',
    '2026-11-07T10:00:00.000Z',
    '2026-11-07T23:00:00.000Z',
  ],
  [
    'SA tepat berlaku',
    SA,
    '2026-11-07T23:00:00.000Z',
    'DS',
    '2026-11-08',
    '2026-11-07T23:00:00.000Z',
    '2026-11-08T11:00:00.000Z',
  ],
  [
    'SA jam 18.00 lama',
    SA,
    '2026-11-08T10:00:00.000Z',
    'DS',
    '2026-11-08',
    '2026-11-07T23:00:00.000Z',
    '2026-11-08T11:00:00.000Z',
  ],
  [
    'SA NS jadwal baru',
    SA,
    '2026-11-08T11:00:00.000Z',
    'NS',
    '2026-11-08',
    '2026-11-08T11:00:00.000Z',
    '2026-11-08T23:00:00.000Z',
  ],
  [
    'SA histori tetap',
    SA,
    '2026-11-01T04:00:00.000Z',
    'DS',
    '2026-11-01',
    '2026-10-31T22:00:00.000Z',
    '2026-11-01T10:00:00.000Z',
  ],
  [
    'SB 1 ms sebelum berlaku',
    SB,
    '2026-11-07T20:59:59.999Z',
    'NS',
    '2026-11-07',
    '2026-11-07T10:00:00.000Z',
    '2026-11-07T21:00:00.000Z',
  ],
  [
    'SB tepat berlaku',
    SB,
    '2026-11-07T21:00:00.000Z',
    'DS',
    '2026-11-08',
    '2026-11-07T21:00:00.000Z',
    '2026-11-08T09:00:00.000Z',
  ],
  [
    'SB jam 06.00 lama',
    SB,
    '2026-11-07T22:00:00.000Z',
    'DS',
    '2026-11-08',
    '2026-11-07T21:00:00.000Z',
    '2026-11-08T09:00:00.000Z',
  ],
  [
    'SC 1 ms sebelum transisi',
    SC,
    '2026-11-07T21:59:59.999Z',
    'NS',
    '2026-11-07',
    '2026-11-07T10:00:00.000Z',
    '2026-11-07T22:00:00.000Z',
  ],
  [
    'SC tepat mulai transisi',
    SC,
    '2026-11-07T22:00:00.000Z',
    'DS',
    '2026-11-08',
    '2026-11-07T22:00:00.000Z',
    '2026-11-08T11:00:00.000Z',
  ],
  [
    'SC jam 18.00 lama tidak ganti',
    SC,
    '2026-11-08T10:00:00.000Z',
    'DS',
    '2026-11-08',
    '2026-11-07T22:00:00.000Z',
    '2026-11-08T11:00:00.000Z',
  ],
  [
    'SC 1 ms sebelum berlaku',
    SC,
    '2026-11-08T10:59:59.999Z',
    'DS',
    '2026-11-08',
    '2026-11-07T22:00:00.000Z',
    '2026-11-08T11:00:00.000Z',
  ],
  [
    'SC tepat berlaku',
    SC,
    '2026-11-08T11:00:00.000Z',
    'NS',
    '2026-11-08',
    '2026-11-08T11:00:00.000Z',
    '2026-11-08T23:00:00.000Z',
  ],
  [
    'SC jam 06.00 lama',
    SC,
    '2026-11-08T22:00:00.000Z',
    'NS',
    '2026-11-08',
    '2026-11-08T11:00:00.000Z',
    '2026-11-08T23:00:00.000Z',
  ],
  ['SC DS jadwal baru', SC, '2026-11-08T23:00:00.000Z', 'DS', '2026-11-09', '2026-11-08T23:00:00.000Z', null],
  [
    'SD 1 ms sebelum berlaku',
    SD,
    '2026-11-08T08:59:59.999Z',
    'DS',
    '2026-11-08',
    '2026-11-07T22:00:00.000Z',
    '2026-11-08T09:00:00.000Z',
  ],
  [
    'SD tepat berlaku',
    SD,
    '2026-11-08T09:00:00.000Z',
    'NS',
    '2026-11-08',
    '2026-11-08T09:00:00.000Z',
    '2026-11-08T21:00:00.000Z',
  ],
  ['SD DS jadwal baru', SD, '2026-11-08T21:00:00.000Z', 'DS', '2026-11-09', '2026-11-08T21:00:00.000Z', null],
]

describe('shiftAtIn', () => {
  it.each(ROWS)('%s', (_label, schedule, at, code, shiftDate, start, end) => {
    const s = shiftAtIn(schedule, d(at))
    expect(s.code).toBe(code)
    expect(s.name).toBe(code === 'DS' ? 'Shift Siang' : 'Shift Malam')
    expect(s.shiftDate).toBe(shiftDate)
    if (start) expect(iso(s.start)).toBe(start)
    if (end) expect(iso(s.end)).toBe(end)
  })

  it('jadwal awal sama dengan perilaku lama', () => {
    const s = shiftAtIn(INITIAL_SCHEDULE, d('2026-11-05T18:30:00Z'))
    expect(s.code).toBe('NS')
    expect(s.shiftDate).toBe('2026-11-05')
    expect(iso(s.start)).toBe('2026-11-05T10:00:00.000Z')
    expect(iso(s.end)).toBe('2026-11-05T22:00:00.000Z')
  })

  it('selalu objek Date baru', () => {
    const a = shiftAtIn(SA, d('2026-11-07T12:00:00Z'))
    a.end.setTime(0)
    expect(iso(vA.effectiveFrom)).toBe('2026-11-07T23:00:00.000Z')
    const b = shiftAtIn(SA, d('2026-11-07T12:00:00Z'))
    expect(iso(b.start)).toBe('2026-11-07T10:00:00.000Z')
    b.start.setTime(0)
    expect(iso(vA.transitionStart as Date)).toBe('2026-11-07T10:00:00.000Z')
  })
})

describe('productionDayIn', () => {
  it.each([
    ['SA hari transisi 25 j', SA, '2026-11-07', '2026-11-06T22:00:00.000Z', '2026-11-07T23:00:00.000Z', 25],
    ['SA hari sesudah 24 j', SA, '2026-11-08', '2026-11-07T23:00:00.000Z', '2026-11-08T23:00:00.000Z', 24],
    ['SB hari transisi 23 j', SB, '2026-11-07', '2026-11-06T22:00:00.000Z', '2026-11-07T21:00:00.000Z', 23],
    ['SC hari transisi 25 j', SC, '2026-11-08', '2026-11-07T22:00:00.000Z', '2026-11-08T23:00:00.000Z', 25],
    ['SD hari transisi 23 j', SD, '2026-11-08', '2026-11-07T22:00:00.000Z', '2026-11-08T21:00:00.000Z', 23],
    [
      'jadwal awal 24 j',
      INITIAL_SCHEDULE,
      '2026-11-05',
      '2026-11-04T22:00:00.000Z',
      '2026-11-05T22:00:00.000Z',
      24,
    ],
  ] as const)('%s', (_label, schedule, date, start, end, hours) => {
    const p = productionDayIn(schedule, date)
    expect(iso(p.start)).toBe(start)
    expect(iso(p.end)).toBe(end)
    expect((p.end.getTime() - p.start.getTime()) / 3_600_000).toBe(hours)
  })
})

describe('shiftByDateIn & previousShiftIn', () => {
  it('shift transisi NS', () => {
    const s = shiftByDateIn(SA, '2026-11-07', 'NS')
    expect(iso(s.start)).toBe('2026-11-07T10:00:00.000Z')
    expect(iso(s.end)).toBe('2026-11-07T23:00:00.000Z')
  })

  it('DS pertama jadwal baru', () => {
    expect(iso(shiftByDateIn(SA, '2026-11-08', 'DS').start)).toBe('2026-11-07T23:00:00.000Z')
  })

  it('shift transisi DS', () => {
    const s = shiftByDateIn(SC, '2026-11-08', 'DS')
    expect(iso(s.start)).toBe('2026-11-07T22:00:00.000Z')
    expect(iso(s.end)).toBe('2026-11-08T11:00:00.000Z')
  })

  it('shift sebelum DS pertama jadwal baru = shift transisi', () => {
    const prev = previousShiftIn(SA, shiftByDateIn(SA, '2026-11-08', 'DS'))
    expect(prev.code).toBe('NS')
    expect(prev.shiftDate).toBe('2026-11-07')
    expect(iso(prev.start)).toBe('2026-11-07T10:00:00.000Z')
    expect(iso(prev.end)).toBe('2026-11-07T23:00:00.000Z')
  })
})

describe('invarian jadwal', () => {
  const dates: string[] = []
  for (let i = 0; i < 14; i++) dates.push(plusDays('2026-11-01', i))

  it.each([
    ['SA', SA],
    ['SB', SB],
    ['SC', SC],
    ['SD', SD],
    ['awal', INITIAL_SCHEDULE],
  ] as const)('%s: tanpa celah, tanpa tumpang tindih, tanggal shift benar', (_label, schedule) => {
    for (const date of dates) {
      const ds = shiftByDateIn(schedule, date, 'DS')
      const ns = shiftByDateIn(schedule, date, 'NS')
      const nextDs = shiftByDateIn(schedule, plusDays(date, 1), 'DS')
      expect(iso(ds.end)).toBe(iso(ns.start))
      expect(iso(ns.end)).toBe(iso(nextDs.start))
      expect(siteDate(ds.start)).toBe(date)
      expect(siteDate(new Date(ds.end.getTime() - 1))).toBe(date)
      expect(siteDate(ns.end)).toBe(plusDays(date, 1))
      for (const x of [ds, ns]) {
        expect(shiftAtIn(schedule, x.start)).toEqual(x)
        expect(shiftAtIn(schedule, new Date(x.end.getTime() - 1))).toEqual(x)
      }
    }
  })
})

describe('rentang', () => {
  it('productionDaysBetween', () => {
    const days = productionDaysBetween(SA, d('2026-11-07T00:00:00Z'), d('2026-11-08T12:00:00Z'))
    expect(days.map((x) => x.date)).toEqual(['2026-11-07', '2026-11-08'])
    expect(iso(days[0]?.end as Date)).toBe('2026-11-07T23:00:00.000Z')
  })

  it('productionDaysBetween di batas tepat tidak ikut hari sebelumnya', () => {
    const days = productionDaysBetween(SA, d('2026-11-07T23:00:00Z'), d('2026-11-08T23:00:00Z'))
    expect(days.map((x) => x.date)).toEqual(['2026-11-08'])
  })

  it('shiftsBetween', () => {
    const list = shiftsBetween(SA, d('2026-11-07T00:00:00Z'), d('2026-11-08T00:00:00Z'))
    expect(list.map((s) => `${s.code} ${s.shiftDate} ${iso(s.start)}`)).toEqual([
      'DS 2026-11-07 2026-11-06T22:00:00.000Z',
      'NS 2026-11-07 2026-11-07T10:00:00.000Z',
      'DS 2026-11-08 2026-11-07T23:00:00.000Z',
    ])
  })

  it('rentang kosong', () => {
    expect(shiftsBetween(SA, d('2026-11-07T00:00:00Z'), d('2026-11-07T00:00:00Z'))).toEqual([])
    expect(productionDaysBetween(SA, d('2026-11-07T00:00:00Z'), d('2026-11-06T00:00:00Z'))).toEqual([])
  })
})

describe('scheduleStatus & trimSchedule', () => {
  it('terjadwal, sedang transisi, sudah berlaku', () => {
    expect(scheduleStatus(SA, d('2026-11-07T02:00:00Z'))).toEqual({
      active: V0,
      inTransition: null,
      scheduled: vA,
    })
    expect(scheduleStatus(SA, d('2026-11-07T12:00:00Z'))).toEqual({
      active: V0,
      inTransition: vA,
      scheduled: null,
    })
    expect(scheduleStatus(SA, d('2026-11-08T00:00:00Z'))).toEqual({
      active: vA,
      inTransition: null,
      scheduled: null,
    })
    expect(scheduleStatus(INITIAL_SCHEDULE, d('2026-11-07T02:00:00Z'))).toEqual({
      active: V0,
      inTransition: null,
      scheduled: null,
    })
  })

  it('trimSchedule menjadikan versi berlaku sebagai versi awal', () => {
    const at = d('2026-11-09T00:00:00Z')
    const t = trimSchedule(SA, at)
    expect(t).toHaveLength(1)
    expect(t[0]).toMatchObject({
      effectiveFrom: SCHEDULE_ORIGIN,
      transitionStart: null,
      dsStart: '07:00',
      nsStart: '19:00',
    })
    expect(shiftAtIn(t, at)).toEqual(shiftAtIn(SA, at))
  })

  it('trimSchedule saat transisi berjalan menyimpan versi berikutnya', () => {
    const t = trimSchedule(SA, d('2026-11-07T12:00:00Z'))
    expect(t).toHaveLength(2)
    expect(t[0]?.dsStart).toBe('06:00')
    expect(t[1]).toEqual(vA)
  })
})

describe('ishomaWindowFor', () => {
  const win = (schedule: ShiftSchedule, date: string, code: ShiftCode) => {
    const w = ishomaWindowFor(schedule, shiftByDateIn(schedule, date, code), 120)
    return w ? `${iso(w.start)}..${iso(w.end)}` : null
  }

  it.each([
    ['awal DS', INITIAL_SCHEDULE, '2026-11-05', 'DS', '2026-11-05T03:30:00.000Z..2026-11-05T05:30:00.000Z'],
    ['awal NS', INITIAL_SCHEDULE, '2026-11-05', 'NS', '2026-11-05T15:30:00.000Z..2026-11-05T17:30:00.000Z'],
    [
      'SA NS transisi pakai versi lama',
      SA,
      '2026-11-07',
      'NS',
      '2026-11-07T15:30:00.000Z..2026-11-07T17:30:00.000Z',
    ],
    ['SA DS jadwal baru', SA, '2026-11-08', 'DS', '2026-11-08T04:30:00.000Z..2026-11-08T06:30:00.000Z'],
    [
      'SA NS jadwal baru 00.30 besok',
      SA,
      '2026-11-08',
      'NS',
      '2026-11-08T16:30:00.000Z..2026-11-08T18:30:00.000Z',
    ],
  ] as const)('%s', (_label, schedule, date, code, expected) => {
    expect(win(schedule, date, code)).toBe(expected)
  })

  it('dipotong di akhir shift transisi', () => {
    const s: ShiftSchedule = [
      V0,
      {
        transitionStart: d('2026-11-07T10:00:00Z'),
        effectiveFrom: d('2026-11-07T16:30:00Z'),
        dsStart: '00:30',
        nsStart: '12:30',
        dsIshomaStart: '03:00',
        nsIshomaStart: '15:00',
      },
    ]
    expect(win(s, '2026-11-07', 'NS')).toBe('2026-11-07T15:30:00.000Z..2026-11-07T16:30:00.000Z')
  })

  it('null kalau ISHOMA mulai setelah shift selesai', () => {
    const s: ShiftSchedule = [
      V0,
      {
        transitionStart: d('2026-11-07T10:00:00Z'),
        effectiveFrom: d('2026-11-07T15:00:00Z'),
        dsStart: '23:00',
        nsStart: '23:45',
        dsIshomaStart: '03:00',
        nsIshomaStart: '15:00',
      },
    ]
    const transition = shiftAtIn(s, d('2026-11-07T12:00:00Z'))
    expect(iso(transition.end)).toBe('2026-11-07T15:00:00.000Z')
    expect(ishomaWindowFor(s, transition, 120)).toBeNull()
  })
})

describe('penahan jadwal per proses', () => {
  it('default versi awal, setShiftSchedule mengubah shiftAt dan shiftByDate', () => {
    expect(currentShiftSchedule()).toEqual(INITIAL_SCHEDULE)
    setShiftSchedule(SA)
    expect(currentShiftSchedule()).toBe(SA)
    const s = shiftAt(d('2026-11-07T22:30:00Z'))
    expect(s.code).toBe('NS')
    expect(s.shiftDate).toBe('2026-11-07')
    expect(iso(shiftByDate('2026-11-08', 'DS').start)).toBe('2026-11-07T23:00:00.000Z')
  })
})

describe('wire & helper', () => {
  it('bolak-balik wire', () => {
    for (const s of [SA, SB, SC, SD, INITIAL_SCHEDULE]) expect(scheduleFromWire(scheduleToWire(s))).toEqual(s)
    expect(scheduleToWire(SA)[0]).toEqual({
      effectiveFrom: null,
      transitionStart: null,
      dsStart: '06:00',
      nsStart: '18:00',
      dsIshomaStart: '11:30',
      nsIshomaStart: '23:30',
    })
    expect(scheduleToWire(SA)[1]?.effectiveFrom).toBe('2026-11-07T23:00:00.000Z')
  })

  it('scheduleFromWire mengurutkan, kosong jadi versi awal', () => {
    const w = scheduleToWire([V0, vD, vC])
    expect(scheduleFromWire(w)).toEqual(
      [V0, vD, vC].sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime()),
    )
    expect(scheduleFromWire([w[2], w[0]] as never)).toEqual([V0, vC])
    expect(scheduleFromWire([])).toEqual(INITIAL_SCHEDULE)
  })

  it('siteMinuteOfDay & plusDays', () => {
    expect(siteMinuteOfDay(d('2026-11-07T02:42:00Z'))).toBe(642)
    expect(plusDays('2026-11-30', 1)).toBe('2026-12-01')
    expect(plusDays('2026-03-01', -1)).toBe('2026-02-28')
  })

  it('fixture B dipakai (vB)', () => {
    expect(vB.dsStart).toBe('05:00')
  })
})

describe('shiftAtIn cache', () => {
  it('hasil sama dengan tanpa cache di sekitar transisi versi (tiap 7 menit, 3 hari)', () => {
    for (const s of [SA, SB, SC, SD]) {
      const start = d('2026-11-06T00:00:00.000Z').getTime()
      for (let t = start; t < start + 3 * 86_400_000; t += 7 * 60_000) {
        // salinan array = kunci cache baru, jadi dihitung ulang dari awal
        expect(shiftAtIn(s, new Date(t))).toEqual(shiftAtIn([...s], new Date(t)))
      }
    }
  })
})
