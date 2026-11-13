import { describe, expect, it } from 'vitest'
import {
  type ActivitySpan,
  activityBand,
  activityText,
  nearestPoint,
  spanAt,
  type TrackPoint,
  trackLines,
} from './track'

const pt = (t: number, lon: number, spd: number): TrackPoint => ({ t: t * 1000, lon, lat: -1, spd, hdg: 0 })

describe('trackLines', () => {
  it('menggabung segmen berurutan dengan bucket speed sama', () => {
    const pts = [
      pt(0, 117, 30),
      pt(5, 117.0001, 30),
      pt(10, 117.0002, 30),
      pt(15, 117.0003, 2),
      pt(20, 117.0004, 2),
    ]
    const lines = trackLines(pts)
    expect(lines).toHaveLength(2)
    expect(lines.map((f) => f.properties?.b)).toEqual([3, 0])
    expect(lines[0]?.geometry).toMatchObject({
      coordinates: [
        [117, -1],
        [117.0001, -1],
        [117.0002, -1],
      ],
    })
    expect(lines[1]?.geometry).toMatchObject({
      coordinates: [
        [117.0002, -1],
        [117.0003, -1],
        [117.0004, -1],
      ],
    })
  })

  it('memutus garis saat jeda data lebih dari 60 detik atau lompatan posisi', () => {
    const pts = [
      pt(0, 117, 30),
      pt(5, 117.0001, 30),
      pt(100, 117.0002, 30),
      pt(105, 117.0003, 30),
      pt(110, 118, 30),
    ]
    expect(trackLines(pts)).toHaveLength(2)
  })
})

describe('nearestPoint', () => {
  const pts = [pt(0, 1, 0), pt(5, 2, 0), pt(10, 3, 0)]
  it('memilih titik dengan waktu terdekat', () => {
    expect(nearestPoint(pts, 3_000)?.lon).toBe(2)
    expect(nearestPoint(pts, 2_000)?.lon).toBe(1)
    expect(nearestPoint(pts, -50_000)?.lon).toBe(1)
    expect(nearestPoint(pts, 99_000)?.lon).toBe(3)
    expect(nearestPoint([], 0)).toBeUndefined()
  })
})

const span = (from: number, to: number, s: Partial<ActivitySpan> = {}): ActivitySpan => ({
  from,
  to,
  st: 'operating',
  act: null,
  rs: null,
  rsName: null,
  ...s,
})

describe('pita aktivitas', () => {
  it('activityBand: delay menang, aktivitas Operasi dikelompokkan, status lain other', () => {
    expect(activityBand('delay', 'hauling')).toBe('delay')
    expect(activityBand('operating', 'loading')).toBe('loading')
    expect(activityBand('operating', 'queue_load')).toBe('queue')
    expect(activityBand('operating', 'queue_dump')).toBe('queue')
    expect(activityBand('operating', 'dumping')).toBe('dumping')
    expect(activityBand('operating', 'returning')).toBe('travel')
    expect(activityBand('operating', 'idle')).toBe('other')
    expect(activityBand('standby', null)).toBe('other')
  })

  it('activityText', () => {
    expect(activityText(span(0, 1, { st: 'delay', rs: 'S06', rsName: 'Menunggu perintah' }))).toBe(
      'Delay S06 Menunggu perintah',
    )
    expect(activityText(span(0, 1, { st: 'delay' }))).toBe('Delay')
    expect(activityText(span(0, 1, { act: 'queue_load' }))).toBe('Queue loading')
    expect(activityText(span(0, 1, { st: 'standby' }))).toBe('Standby')
  })

  it('spanAt: rentang yang memuat waktu, celah = undefined', () => {
    const spans = [span(0, 10), span(10, 20, { act: 'loading' }), span(30, 40)]
    expect(spanAt(spans, 0)?.from).toBe(0)
    expect(spanAt(spans, 10)?.act).toBe('loading')
    expect(spanAt(spans, 25)).toBeUndefined()
    expect(spanAt(spans, 39)?.from).toBe(30)
    expect(spanAt(spans, 40)).toBeUndefined()
    expect(spanAt([], 5)).toBeUndefined()
  })
})
