import { describe, expect, it } from 'vitest'
import { checkExtent, maxZoomFor, sniffMapFile, tmsRow, unionBounds } from './site-map'

const bytes = (s: string) => new TextEncoder().encode(s)

describe('sniffMapFile', () => {
  it('kenali PDF dan TIFF dari byte awal', () => {
    expect(sniffMapFile(bytes('%PDF-1.7'))).toBe('pdf')
    expect(sniffMapFile(new Uint8Array([0x49, 0x49, 0x2a, 0x00]))).toBe('tiff')
    expect(sniffMapFile(new Uint8Array([0x4d, 0x4d, 0x00, 0x2b]))).toBe('tiff')
  })
  it('tolak selain itu', () => {
    expect(sniffMapFile(bytes('PK\x03\x04'))).toBeNull()
    expect(sniffMapFile(new Uint8Array([]))).toBeNull()
  })
})

describe('checkExtent', () => {
  it('area site wajar lolos', () => {
    expect(checkExtent([116.82, -0.64, 116.8775, -0.5973])).toBe('ok')
  })
  it('di luar Kalimantan Timur', () => {
    expect(checkExtent([0, 0, 1, 1])).toBe('OUT_OF_REGION')
  })
  it('terlalu luas', () => {
    expect(checkExtent([126, -1, 127, 0])).toBe('AREA_TOO_LARGE')
    expect(checkExtent([116.8, -0.7, 116.9, -0.6])).toBe('AREA_TOO_LARGE') // sekitar 123 km2
  })
  it('batas wilayah 94..142, -11..6', () => {
    expect(checkExtent([93.9, 0, 94.0, 0.01])).toBe('OUT_OF_REGION')
    expect(checkExtent([116.8, -11.1, 116.81, -11.09])).toBe('OUT_OF_REGION')
    expect(checkExtent([116.8, 5.99, 116.81, 6.01])).toBe('OUT_OF_REGION')
  })
})

describe('maxZoomFor', () => {
  it('dibatasi 14 sampai 20', () => {
    expect(maxZoomFor(0.05, -0.1)).toBe(20)
    expect(maxZoomFor(1.2, -0.6)).toBe(17)
    expect(maxZoomFor(50, 0)).toBe(14)
  })
})

describe('tmsRow', () => {
  it('balik baris XYZ ke TMS', () => {
    expect(tmsRow(3, 0)).toBe(7)
    expect(tmsRow(0, 0)).toBe(0)
  })
})

describe('unionBounds', () => {
  it('tanpa bounds kedua: bounds pertama + pad', () => {
    const [[w, s], [e, n]] = unionBounds([116.82, -0.64, 116.88, -0.6], null, 0.01)
    expect(w).toBeCloseTo(116.81, 9)
    expect(s).toBeCloseTo(-0.65, 9)
    expect(e).toBeCloseTo(116.89, 9)
    expect(n).toBeCloseTo(-0.59, 9)
  })
  it('gabung dua bounds', () => {
    const [[w, s], [e, n]] = unionBounds([116.82, -0.64, 116.88, -0.6], [116.8, -0.62, 116.85, -0.5], 0)
    expect([w, s, e, n]).toEqual([116.8, -0.64, 116.88, -0.5])
  })
})
