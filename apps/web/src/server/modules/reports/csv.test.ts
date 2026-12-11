import { DEFAULT_SITE_TZ as SITE_TZ, setDisplayTimeZone } from '@fms/domain'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const { buildCsv, csvCell } = await import('./csv')

describe('csvCell', () => {
  afterEach(() => setDisplayTimeZone(SITE_TZ))

  it('kutip RFC 4180: koma, kutip ganda, baris baru', () => {
    expect(csvCell('biasa')).toBe('biasa')
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('kata "kutip"')).toBe('"kata ""kutip"""')
    expect(csvCell('baris\nbaru')).toBe('"baris\nbaru"')
    expect(csvCell('cr\r')).toBe('"cr\r"')
  })

  it('CSV injection: awalan rumus diberi kutip tunggal', () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)")
    expect(csvCell('+62')).toBe("'+62")
    expect(csvCell('-1+2')).toBe("'-1+2")
    expect(csvCell('@cmd')).toBe("'@cmd")
    expect(csvCell('\tx')).toBe("'\tx")
    expect(csvCell('\rx')).toBe('"\'\rx"')
    expect(csvCell('=HYPERLINK("x","y")')).toBe('"\'=HYPERLINK(""x"",""y"")"')
  })

  it('angka mentah, kosong, tanggal jam dinding zona tampilan', () => {
    expect(csvCell(-12.5)).toBe('-12.5')
    expect(csvCell(0.785)).toBe('0.785')
    expect(csvCell(Number.NaN)).toBe('')
    expect(csvCell(null)).toBe('')
    expect(csvCell(undefined)).toBe('')
    const at = new Date('2026-11-13T23:30:00Z')
    expect(csvCell(at)).toBe('2026-11-14 07:30')
    setDisplayTimeZone('Asia/Jakarta')
    expect(csvCell(at)).toBe('2026-11-14 06:30')
  })
})

describe('buildCsv', () => {
  it('BOM, kop, bagian berurutan dipisah baris kosong, CRLF', () => {
    const csv = buildCsv('Laporan X', 'Hari ini', 'Site A', [
      {
        name: 'Bagian 1',
        note: 'catatan',
        columns: [
          { header: 'Unit', key: 'u' },
          { header: 'Volume', key: 'v' },
        ],
        rows: [
          { u: 'DT-101', v: 1200.5 },
          { u: 'Ayu, S', v: null },
        ],
      },
      { name: 'Bagian 2', columns: [{ header: 'A', key: 'a' }], rows: [] },
    ])
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(csv.slice(1).split('\r\n')).toEqual([
      'Laporan X',
      '"Site A, periode Hari ini"',
      '',
      'Bagian 1',
      'catatan',
      'Unit,Volume',
      'DT-101,1200.5',
      '"Ayu, S",',
      '',
      'Bagian 2',
      'A',
      '',
    ])
  })
})
