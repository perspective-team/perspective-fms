import { accessKeysOf, validateAccessSave } from '@fms/domain'
import { ACCESS_CATALOG, type AccessData, accessMapFromSeed, BUILTIN_ROLES, ROLE_NAMES } from '@fms/shared'
import { masterFiles } from '@fms/shared/master'
import { describe, expect, it } from 'vitest'
import { PAGE_KEYS } from '@/lib/nav'
import {
  changedCells,
  type Draft,
  draftChanges,
  draftPayload,
  EMPTY_DRAFT,
  effectiveRole,
  mapFromData,
  pruneDraft,
  setHome,
  toggleKey,
} from './draft'

const MAP = accessMapFromSeed(masterFiles.users().role_access)

function data(version: number): AccessData {
  return {
    roles: BUILTIN_ROLES.map((id) => ({
      id,
      name: ROLE_NAMES[id],
      baseRole: id === 'admin_pusat' ? 'admin' : id,
      isBuiltin: true,
      fullAccess: MAP[id].fullAccess,
      homeKey: MAP[id].homeKey,
      userCount: 1,
      usedBy: 1,
      keys: accessKeysOf(MAP, id),
    })),
    catalog: [...ACCESS_CATALOG],
    version,
    updatedAt: null,
    updatedBy: null,
    canEdit: true,
  }
}

const D = data(7)
const SAFETY = accessKeysOf(MAP, 'safety')

describe('draft hak akses', () => {
  it('centang BBM safety: satu sel berubah, payload versi 7', () => {
    const d1 = toggleKey(D, EMPTY_DRAFT, 'safety', 'fuel')
    expect(changedCells(D, d1)).toEqual(new Set(['safety:fuel']))
    const p = draftPayload(D, d1)
    expect(p.version).toBe(7)
    expect(p.roles).toHaveLength(1)
    expect(p.roles[0]?.id).toBe('safety')
    expect([...(p.roles[0]?.keys ?? [])].sort()).toEqual([...SAFETY, 'fuel'].sort())
    expect(p.roles[0]?.homeKey).toBe('live')
  })

  it('centang lagi: draft kosong', () => {
    const d1 = toggleKey(D, EMPTY_DRAFT, 'safety', 'fuel')
    const d2 = toggleKey(D, d1, 'safety', 'fuel')
    expect(d2).toEqual(EMPTY_DRAFT)
    expect(d2.baseVersion).toBeNull()
    expect(changedCells(D, d2).size).toBe(0)
  })

  it('cabut halaman awal: pindah otomatis, centang lagi kembali', () => {
    const d1 = toggleKey(D, EMPTY_DRAFT, 'safety', 'live')
    const r = effectiveRole(D, d1, 'safety')
    // menu pertama yang tersisa setelah Peta Live = Unit
    expect(r.homeKey).toBe('units')
    expect(r.homeAuto).toBe(true)
    expect(changedCells(D, d1)).toEqual(new Set(['safety:live', 'safety:home']))
    const d2 = toggleKey(D, d1, 'safety', 'live')
    expect(d2).toEqual(EMPTY_DRAFT)
  })

  it('setHome: halaman awal manual, bukan otomatis', () => {
    const d1 = setHome(D, EMPTY_DRAFT, 'safety', 'alerts')
    const r = effectiveRole(D, d1, 'safety')
    expect(r.homeKey).toBe('alerts')
    expect(r.homeAuto).toBe(false)
    expect(changedCells(D, d1)).toEqual(new Set(['safety:home']))
    expect(setHome(D, d1, 'safety', 'live')).toEqual(EMPTY_DRAFT)
  })

  it('kolom developer dan Hak akses admin tidak bisa diubah', () => {
    const d1: Draft = toggleKey(D, EMPTY_DRAFT, 'safety', 'fuel')
    expect(toggleKey(D, d1, 'developer', 'fuel')).toBe(d1)
    expect(toggleKey(D, d1, 'safety', 'access')).toBe(d1)
    expect(setHome(D, d1, 'developer', 'alerts')).toBe(d1)
    expect(effectiveRole(D, d1, 'developer').fullAccess).toBe(true)
  })

  it('data dimuat ulang ke versi 8: payload tetap versi dasar draft', () => {
    const d1 = toggleKey(D, EMPTY_DRAFT, 'safety', 'fuel')
    expect(draftPayload(data(8), d1).version).toBe(7)
  })

  it('server dimuat ulang dan sama dengan draft: draft role dibuang, versi dasar ikut hilang', () => {
    const d1 = toggleKey(D, EMPTY_DRAFT, 'safety', 'fuel')
    const d8 = data(8)
    const fresh: AccessData = {
      ...d8,
      roles: d8.roles.map((r) => (r.id === 'safety' ? { ...r, keys: [...r.keys, 'fuel'] } : r)),
    }
    expect(pruneDraft(fresh, d1)).toEqual(EMPTY_DRAFT)
    expect(draftPayload(fresh, pruneDraft(fresh, d1)).version).toBe(8)
  })

  it('pruneDraft: role yang masih beda tetap, versi dasar lama dipertahankan', () => {
    const d1 = toggleKey(D, toggleKey(D, EMPTY_DRAFT, 'safety', 'fuel'), 'safety', 'alerts')
    expect(pruneDraft(data(8), d1)).toBe(d1)
    expect(pruneDraft(D, EMPTY_DRAFT)).toBe(EMPTY_DRAFT)
  })

  it('role buatan sendiri bisa diubah, draftnya dibuang kalau role-nya dihapus', () => {
    const withCustom: AccessData = {
      ...D,
      roles: [
        ...D.roles,
        {
          id: 'c_1',
          name: 'Pengawas',
          baseRole: 'safety',
          isBuiltin: false,
          fullAccess: false,
          homeKey: 'live',
          userCount: 0,
          usedBy: 0,
          keys: ['live'],
        },
      ],
    }
    const d1 = toggleKey(withCustom, EMPTY_DRAFT, 'c_1', 'fuel')
    expect(changedCells(withCustom, d1)).toEqual(new Set(['c_1:fuel']))
    expect(draftChanges(withCustom, d1)).toMatchObject([
      { roleId: 'c_1', roleName: 'Pengawas', added: ['fuel'] },
    ])
    expect(toggleKey(withCustom, d1, 'c_1', 'access')).toBe(d1)
    expect(pruneDraft(D, d1)).toEqual(EMPTY_DRAFT)
  })

  it('cabut semua menu safety: validasi no_menu', () => {
    let draft: Draft = EMPTY_DRAFT
    for (const k of SAFETY) draft = toggleKey(D, draft, 'safety', k)
    const payload = draftPayload(D, draft)
    const res = validateAccessSave(mapFromData(D), payload.roles, PAGE_KEYS)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.issues).toContainEqual({ roleId: 'safety', code: 'no_menu' })
  })
})
