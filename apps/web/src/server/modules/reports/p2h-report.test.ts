import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const { p2hReportRow, p2hSheets, p2hSummary } = await import('./p2h-report')
type Raw = import('./p2h-report').RawP2hShift

const base: Raw = {
  shiftDate: '2026-12-01',
  shiftCode: 'DS',
  operatorId: 'OPR-1001',
  name: 'Budi',
  employeeNo: 'BKA-1001',
  crew: 'A',
  unitId: 'DT-101',
  loginAt: new Date('2026-11-30T22:05:00Z'),
  p2h: { failed: [], warnings: [], at: '2026-11-30T22:10:00Z' },
  fitRisks: [],
  fitAt: new Date('2026-11-30T22:12:00Z'),
}

describe('p2hReportRow', () => {
  it('lulus dan fit', () => {
    const r = p2hReportRow(base)
    expect(r).toMatchObject({
      date: '2026-12-01',
      shift: 'Shift Siang',
      crew: 'A',
      name: 'Budi',
      employeeNo: 'BKA-1001',
      unitId: 'DT-101',
      p2h: 'Lulus',
      findingCount: 0,
      findings: '',
      fit: 'Fit',
      fitRisks: '',
    })
    expect(r.p2hAt?.toISOString()).toBe('2026-11-30T22:10:00.000Z')
    expect(r.fitAt?.toISOString()).toBe('2026-11-30T22:12:00.000Z')
  })

  it('gagal: temuan stop + boleh jalan, kode dan alasan; belum fit dengan jawaban berisiko', () => {
    const r = p2hReportRow({
      ...base,
      p2h: {
        failed: ['x1'],
        warnings: ['a01'],
        reasons: { x1: 'rem blong', a01: null },
        findings: { x1: { label: 'Fungsi rem', code: 'AA', action: 'stop' } },
      },
      fitRisks: ['slept6h', 'medication'],
    })
    expect(r.p2h).toBe('Gagal')
    expect(r.findingCount).toBe(2)
    expect(r.findings).toBe('Fungsi rem [AA]: rem blong; Level oli engine')
    // P2H sesi lama tanpa `at`: jam login
    expect(r.p2hAt?.toISOString()).toBe('2026-11-30T22:05:00.000Z')
    expect(r.fit).toBe('Belum fit')
    expect(r.fitRisks).toBe('tidur kurang dari 6 jam, sedang minum obat')
  })

  it('terjadwal tanpa sesi: Belum P2H, belum isi form bugar, kosong', () => {
    const r = p2hReportRow({
      ...base,
      loginAt: null,
      p2h: null,
      fitRisks: null,
      fitAt: null,
      employeeNo: null,
    })
    expect(r).toMatchObject({
      p2h: 'Belum P2H',
      fit: 'Belum isi',
      p2hAt: null,
      fitAt: null,
      employeeNo: null,
    })
  })
})

describe('p2hSummary', () => {
  it('persen P2H selesai, gagal, belum fit', () => {
    const rows = [
      base,
      { ...base, p2h: { failed: ['a01'] }, fitRisks: ['ready'] },
      { ...base, p2h: null, fitRisks: null, fitAt: null },
      { ...base, shiftCode: 'NS' as const, crew: 'B' as const },
    ].map(p2hReportRow)
    expect(p2hSummary(rows)).toEqual({
      total: 4,
      done: 3,
      donePct: 0.75,
      failed: 1,
      notDone: 1,
      unfit: 1,
      fitMissing: 1,
      findings: 1,
    })
    expect(p2hSummary([]).donePct).toBeNull()
  })

  it('lembar ringkasan + per operator, kolom ada di setiap baris', () => {
    const sheets = p2hSheets([base])
    expect(sheets.map((s) => s.name)).toEqual(['Ringkasan', 'P2H per operator'])
    const detail = sheets[1]
    for (const c of detail?.columns ?? []) expect(detail?.rows[0]).toHaveProperty(c.key)
    expect(detail?.columns.find((c) => c.key === 'p2hAt')?.header).toBe('Waktu P2H (WITA)')
  })
})
