import { describe, expect, it } from 'vitest'
import { p2hFindingViews } from './p2h'

describe('p2hFindingViews', () => {
  it('sesi baru: label dan kode dari snapshot template', () => {
    const p = {
      templateId: 'P2H-ADT',
      failed: ['i02'],
      warnings: ['i13'],
      reasons: { i02: 'berat', i13: 'retak' },
      findings: {
        i02: { label: 'KONDISI STEERING - CYLINDER', code: 'AA', action: 'stop' as const },
        i13: { label: 'KONDISI KACA SPION', code: 'A', action: 'fix_24h' as const },
      },
    }
    expect(p2hFindingViews(p, 'failed')).toEqual([
      { key: 'i02', label: 'KONDISI STEERING - CYLINDER', code: 'AA', action: 'stop', reason: 'berat' },
    ])
    expect(p2hFindingViews(p, 'warnings')[0]).toMatchObject({ code: 'A', action: 'fix_24h' })
  })

  it('sesi lama tanpa template: label checklist lama, kunci tak dikenal tampil apa adanya', () => {
    const p = { failed: ['a01', 'zz'], reasons: { a01: 'kurang' } }
    expect(p2hFindingViews(p, 'failed')).toEqual([
      { key: 'a01', label: 'Level oli engine', code: null, action: null, reason: 'kurang' },
      { key: 'zz', label: 'zz', code: null, action: null, reason: null },
    ])
    expect(p2hFindingViews(p, 'warnings')).toEqual([])
    expect(p2hFindingViews(null, 'failed')).toEqual([])
  })
})
