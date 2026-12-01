import { readValidated } from '@fms/shared/config'
import { p2hTemplatesFileSchema } from '@fms/shared/master'
import { describe, expect, it } from 'vitest'
import { P2H_NO_FORM_CLASSES, p2hSeedRows } from './p2h-rows'

const load = (path: string) => readValidated(path, p2hTemplatesFileSchema).templates

describe('p2hSeedRows', () => {
  it('wbn: 4 form klien, light_vehicle ikut form DT/WT/FT/ST/MH, alat diam tanpa template', () => {
    const { templates, items } = p2hSeedRows(load('data/profiles/wbn/p2h-templates.json'))
    expect(templates.map((t) => [t.id, items.filter((i) => i.templateId === t.id).length])).toEqual([
      ['P2H-ADT', 32],
      ['P2H-DTH', 27],
      ['P2H-EXC', 34],
      ['P2H-DOZER', 34],
    ])
    const dth = templates.find((t) => t.id === 'P2H-DTH')
    expect(dth?.unitClasses).toContain('light_vehicle')
    const all = templates.flatMap((t) => t.unitClasses)
    for (const c of P2H_NO_FORM_CLASSES) expect(all).not.toContain(c)
    expect(templates.find((t) => t.id === 'P2H-EXC')?.dangerCodes.A?.action).toBe('stop')
    expect(items[0]).toMatchObject({ templateId: 'P2H-ADT', itemKey: 'i01', sectionCode: 'A' })
  })

  it('bka: satu checklist untuk semua kelas batubara, kunci lama a01..b15, rem/kemudi/ban AA', () => {
    const { templates, items } = p2hSeedRows(load('data/master/p2h-templates.json'))
    expect(templates).toHaveLength(1)
    expect(items).toHaveLength(39)
    expect(items.filter((i) => i.dangerCode === 'AA').map((i) => i.itemKey)).toEqual([
      'a13',
      'a16',
      'a23',
      'b02',
      'b03',
      'b15',
    ])
  })

  it('kode bahaya yang tidak dijelaskan di danger_codes ditolak', () => {
    const [t] = load('data/master/p2h-templates.json')
    if (!t) throw new Error('template bka kosong')
    const onlyStop = { AA: { action: 'stop' as const, label: 'Stop' } }
    expect(() => p2hSeedRows([{ ...t, danger_codes: onlyStop }])).toThrow(/kode bahaya A /)
  })
})
