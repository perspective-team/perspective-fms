import { describe, expect, it } from 'vitest'
import { operatorProfileSchema, operatorUpdateSchema, PHOTO_MAX_BYTES, photoProblem } from './master-records'
import { initials, photoUrl, rosterPhotoUrl, tabletPhotoUrl } from './operator-photo'

describe('NIK operator', () => {
  const parse = (employeeNo: string | null) =>
    operatorProfileSchema.safeParse({ name: 'Agus Setiawan', employeeNo })

  it('format BKA-192803 dan angka saja lolos, huruf kecil jadi besar', () => {
    expect(parse('BKA-192803').success).toBe(true)
    expect(parse('8812345601').success).toBe(true)
    expect(parse(' bka-1928 ').data?.employeeNo).toBe('BKA-1928')
  })

  it('kosong boleh (null), terlalu pendek, spasi, atau simbol ditolak', () => {
    expect(parse(null).success).toBe(true)
    expect(parse('AB1').success).toBe(false)
    expect(parse('BKA 1928').success).toBe(false)
    expect(parse('BKA/1928').success).toBe(false)
    expect(parse('X'.repeat(31)).success).toBe(false)
  })

  it('nama wajib minimal 2 huruf', () => {
    expect(operatorProfileSchema.safeParse({ name: ' A ', employeeNo: null }).success).toBe(false)
  })

  it('form Master Data memakai aturan NIK yang sama', () => {
    const base = {
      name: 'Agus',
      crew: 'A',
      role: 'operator',
      title: null,
      simperNumber: null,
      simperPermits: null,
      simperExpiry: null,
      isActive: true,
      pin: null,
    }
    expect(operatorUpdateSchema.safeParse({ ...base, employeeNo: 'BKA 1' }).success).toBe(false)
    expect(operatorUpdateSchema.safeParse({ ...base, employeeNo: 'BKA-192803' }).success).toBe(true)
  })
})

describe('foto operator', () => {
  it('JPG, PNG, WebP sampai 200 KB lolos', () => {
    expect(photoProblem('image/jpeg', 30_000)).toBeNull()
    expect(photoProblem('image/png', PHOTO_MAX_BYTES)).toBeNull()
    expect(photoProblem('image/webp', 1)).toBeNull()
  })

  it('jenis lain, kosong, atau kebesaran ditolak dengan pesan', () => {
    expect(photoProblem('image/gif', 100)).toMatch(/JPG, PNG, atau WebP/)
    expect(photoProblem('', 100)).toMatch(/JPG/)
    expect(photoProblem('image/jpeg', 0)).toMatch(/kosong/)
    expect(photoProblem('image/jpeg', PHOTO_MAX_BYTES + 1)).toMatch(/200 KB/)
  })

  it('inisial dua kata pertama, URL foto berversi', () => {
    expect(initials('agus setiawan putra')).toBe('AS')
    expect(initials('Budi')).toBe('B')
    expect(initials('  ')).toBe('?')
    expect(photoUrl('OPR-1001', null)).toBeNull()
    expect(photoUrl('OPR-1001', '2026-11-13T01:00:00.000Z')).toBe(
      '/api/operators/OPR-1001/photo?v=2026-11-13T01%3A00%3A00.000Z',
    )
    expect(tabletPhotoUrl(null)).toBeNull()
    expect(tabletPhotoUrl('2026-11-13T01:00:00.000Z')).toBe(
      '/api/tablet/photo?v=2026-11-13T01%3A00%3A00.000Z',
    )
    expect(rosterPhotoUrl('DT-101', 'OPR-1001', null)).toBeNull()
    expect(rosterPhotoUrl('DT-101', 'OPR-1001', '2026-11-13T01:00:00.000Z')).toBe(
      '/api/tablet/operators/OPR-1001/photo?unit=DT-101&v=2026-11-13T01%3A00%3A00.000Z',
    )
  })
})
