import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const { parseDxfDesign } = await import('./dxf-import')

const sample = readFileSync(
  new URL('../../../../../../e2e/fixtures/maps/design-sample.dxf', import.meta.url),
  'utf8',
)

function fail(fn: () => unknown) {
  try {
    fn()
  } catch (e) {
    return e as { status: number; code: string }
  }
  throw new Error('harusnya gagal')
}

describe('parseDxfDesign', () => {
  it('design-sample.dxf: 6 garis, 5 titik, elevasi sesuai skrip', () => {
    const r = parseDxfDesign(sample)
    expect(r.lines).toHaveLength(6)
    expect(r.points).toHaveLength(5)
    // 3 POLYLINE 3D, 2 LWPOLYLINE (elevation), 1 LINE (tanpa elevasi)
    expect(r.lines.map((l) => l.elev)).toEqual([300, 290, 280, 270, 260, null])
    expect(r.lines.map((l) => l.closed)).toEqual([true, true, true, true, true, false])
    expect(r.lines[5]?.coords).toHaveLength(2)
    expect(r.lines.every((l) => l.coords.every((c) => c.length === 2))).toBe(true)
    expect(r.points.map((p) => p.elev)).toEqual([305.2, 301.5, 295.75, 288.4, 275])
    expect(r.lines[0]?.layer).toBe('BENCH_300')
    expect(r.points[0]).toMatchObject({ layer: 'SURVEY', x: expect.any(Number), y: expect.any(Number) })
  })

  it('POLYLINE dengan z beda-beda: elev null, vertex tetap 2D', () => {
    const dxf = [
      '0\nSECTION\n2\nENTITIES',
      '0\nPOLYLINE\n8\nA\n66\n1\n70\n8',
      '0\nVERTEX\n8\nA\n10\n1\n20\n1\n30\n5',
      '0\nVERTEX\n8\nA\n10\n2\n20\n2\n30\n6',
      '0\nSEQEND\n8\nA',
      '0\nENDSEC\n0\nEOF',
    ].join('\n')
    const r = parseDxfDesign(dxf)
    expect(r.lines).toEqual([
      {
        layer: 'A',
        coords: [
          [1, 1],
          [2, 2],
        ],
        elev: null,
        closed: false,
      },
    ])
  })

  it('tanpa garis atau titik: DXF_EMPTY; teks acak: DXF_INVALID', () => {
    const onlyText =
      '0\nSECTION\n2\nENTITIES\n0\nTEXT\n8\n0\n10\n1\n20\n1\n40\n2\n1\nhalo\n0\nENDSEC\n0\nEOF\n'
    expect(fail(() => parseDxfDesign(onlyText))).toMatchObject({ status: 400, code: 'DXF_EMPTY' })
    expect(fail(() => parseDxfDesign('ini bukan file dxf\nsama sekali'))).toMatchObject({
      status: 400,
      code: 'DXF_INVALID',
    })
  })

  it('lebih dari 100.000 vertex: DXF_TOO_MANY', () => {
    const pts = Array.from({ length: 100_001 }, (_, i) => `0\nPOINT\n8\nP\n10\n${i}\n20\n0\n30\n1`).join('\n')
    const dxf = `0\nSECTION\n2\nENTITIES\n${pts}\n0\nENDSEC\n0\nEOF\n`
    expect(fail(() => parseDxfDesign(dxf))).toMatchObject({ status: 400, code: 'DXF_TOO_MANY' })
  })
})
