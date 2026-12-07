import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const { p2hReportRow, p2hSessionDetail, p2hSheets, p2hSummary } = await import('./p2h-report')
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
  sessionId: 41,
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
    expect(sheets.map((s) => s.summary === true)).toEqual([true, false])
    const detail = sheets[1]
    // kunci rincian sesi ikut di baris (bukan kolom, jadi tidak keluar di Excel/CSV)
    expect(detail?.rows[0]?.sessionId).toBe(41)
    expect(detail?.columns.some((c) => c.key === 'sessionId')).toBe(false)
    for (const c of detail?.columns ?? []) expect(detail?.rows[0]).toHaveProperty(c.key)
    expect(detail?.columns.find((c) => c.key === 'p2hAt')?.header).toBe('Waktu P2H (WITA)')
  })
})

describe('p2hSessionDetail', () => {
  const session: import('./p2h-report').RawP2hSession = {
    id: 7,
    shiftDate: '2026-12-01',
    shiftCode: 'DS',
    unitId: 'DT-101',
    source: 'tablet',
    operatorName: 'Budi',
    employeeNo: 'BKA-1001',
    crew: 'A',
    loginAt: new Date('2026-11-30T22:05:00Z'),
    p2h: {
      templateId: 'DT-R003',
      items: { x1: true, x2: false, x3: false },
      reasons: { x2: 'rem blong', x3: 'spion retak' },
      findings: {
        x2: { label: 'Fungsi rem', code: 'AA', action: 'stop' },
        x3: { label: 'Spion', code: 'A', action: 'fix_24h' },
      },
      failed: ['x2'],
      warnings: ['x3'],
      hm: 1234.5,
      note: 'cek ulang',
      at: '2026-11-30T22:10:00Z',
    },
    templateTitle: 'P2H Dump Truck',
    docNo: 'FR.STM.MO-002',
    revision: '003',
    dangerCodes: { AA: { action: 'stop', label: 'Stop' }, A: { action: 'fix_24h', label: '1 x 24 jam' } },
    items: [
      { key: 'x1', sectionCode: 'A', sectionTitle: 'Luar kabin', label: 'Ban', dangerCode: 'A' },
      { key: 'x2', sectionCode: 'B', sectionTitle: 'Dalam kabin', label: 'Fungsi rem', dangerCode: 'AA' },
      { key: 'x3', sectionCode: 'B', sectionTitle: 'Dalam kabin', label: 'Spion', dangerCode: 'A' },
    ],
    slept6h: false,
    onMedication: false,
    hasProblem: false,
    ready: true,
    fitAt: new Date('2026-11-30T22:12:00Z'),
  }

  it('jawaban per poin template, kode bahaya, temuan, form bugar', () => {
    const d = p2hSessionDetail(session)
    expect(d).toMatchObject({
      sessionId: 7,
      shiftName: 'Shift Siang',
      operatorName: 'Budi',
      unitId: 'DT-101',
      p2h: {
        state: 'fail',
        at: '2026-11-30T22:10:00Z',
        hm: 1234.5,
        note: 'cek ulang',
        template: { title: 'P2H Dump Truck', docNo: 'FR.STM.MO-002', revision: '003' },
      },
      fit: {
        at: '2026-11-30T22:12:00.000Z',
        answers: { slept6h: false, medication: false, problem: false, ready: true },
      },
    })
    expect(d.p2h.items).toEqual([
      {
        key: 'x1',
        section: 'Luar kabin',
        label: 'Ban',
        ok: true,
        reason: null,
        code: 'A',
        action: 'fix_24h',
      },
      {
        key: 'x2',
        section: 'Dalam kabin',
        label: 'Fungsi rem',
        ok: false,
        reason: 'rem blong',
        code: 'AA',
        action: 'stop',
      },
      {
        key: 'x3',
        section: 'Dalam kabin',
        label: 'Spion',
        ok: false,
        reason: 'spion retak',
        code: 'A',
        action: 'fix_24h',
      },
    ])
    expect(d.p2h.findings.map((f) => f.key)).toEqual(['x2', 'x3'])
    expect(JSON.stringify(d)).not.toContain('sim_profile')
  })

  it('sesi simulasi: tanpa template dan tanpa jawaban per poin, form bugar belum diisi', () => {
    const d = p2hSessionDetail({
      ...session,
      source: 'sim',
      p2h: { items: {}, failed: [], at: '2026-11-30T22:06:00Z' },
      templateTitle: null,
      docNo: null,
      revision: null,
      dangerCodes: null,
      items: [],
      slept6h: null,
      onMedication: null,
      hasProblem: null,
      ready: null,
      fitAt: null,
    })
    expect(d.p2h).toMatchObject({ state: 'pass', items: [], findings: [], template: null, hm: null })
    expect(d.fit).toBeNull()
  })

  it('sesi lama tanpa template: label dari checklist lama, belum P2H = tanpa waktu', () => {
    const d = p2hSessionDetail({ ...session, items: [], p2h: { items: { a01: false, b03: true } } })
    expect(d.p2h.items.map((i) => [i.label, i.ok, i.code])).toEqual([
      ['Level oli engine', false, null],
      ['Fungsi steering', true, null],
    ])
    expect(p2hSessionDetail({ ...session, p2h: null }).p2h).toMatchObject({ state: 'none', at: null })
  })
})
