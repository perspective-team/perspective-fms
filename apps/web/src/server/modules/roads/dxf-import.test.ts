import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const { guessSignType, limitFromText, parseDxf } = await import('./dxf-import')

const fixture = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8')

async function fail(fn: () => unknown) {
  try {
    fn()
  } catch (e) {
    return e as { status: number; code: string }
  }
  throw new Error('harusnya gagal')
}

describe('parseDxf', () => {
  it('mini.dxf: 2 rambu + 1 STA, polyline dilewati, teks terdekat <= 10 m', () => {
    const r = parseDxf(fixture('./__fixtures__/mini.dxf'))
    expect(r.skipped).toBe(1)
    expect(r.candidates.filter((c) => c.kind === 'sign')).toHaveLength(2)
    expect(r.candidates.filter((c) => c.kind === 'sta')).toHaveLength(1)
    const speed = r.candidates.find((c) => c.block === 'RAMBU_BATAS_KECEPATAN')
    expect(speed).toMatchObject({ kind: 'sign', x: 500000, y: 9930000, text: '20' })
    expect(r.candidates.find((c) => c.block === 'LOGO_PT')?.text).toBeNull()
    expect(r.candidates.find((c) => c.kind === 'sta')?.text).toBe('Awas longsor')
  })

  it('bukan DXF: DXF_INVALID; tanpa INSERT/POINT: DXF_EMPTY', async () => {
    expect(await fail(() => parseDxf('ini bukan file dxf\nsama sekali'))).toMatchObject({
      status: 400,
      code: 'DXF_INVALID',
    })
    const onlyLine = '0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n1\n20\n1\n11\n2\n21\n2\n0\nENDSEC\n0\nEOF\n'
    expect(await fail(() => parseDxf(onlyLine))).toMatchObject({ status: 400, code: 'DXF_EMPTY' })
  })
})

describe('tebak jenis & angka batas', () => {
  it('guessSignType dari nama blok', () => {
    expect(guessSignType('RAMBU_BATAS_KECEPATAN')).toBe('speed_limit')
    expect(guessSignType('rambu_tikungan')).toBe('sharp_curve')
    expect(guessSignType('RAMBU_STOP')).toBe('stop')
    expect(guessSignType('LOGO_PT')).toBeNull()
  })
  it('limitFromText: angka pertama 5 sampai 80', () => {
    expect(limitFromText('BATAS 30 KM/JAM')).toBe(30)
    expect(limitFromText('100')).toBeNull()
    expect(limitFromText(null)).toBeNull()
  })
})
