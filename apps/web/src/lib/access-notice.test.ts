import { describe, expect, it } from 'vitest'
import {
  ACCESS_REVOKED_KEY,
  ACCESS_SEEN_KEY,
  compareMenuKeys,
  deniedNotice,
  mergeRevoked,
} from './access-notice'

describe('compareMenuKeys', () => {
  it('belum pernah tersimpan: tidak berubah', () => {
    expect(compareMenuKeys(null, ['live'])).toEqual({ changed: false, removed: [] })
  })
  it('menu dicabut: berubah, daftar yang hilang', () => {
    expect(compareMenuKeys(['live', 'fuel'], ['live'])).toEqual({ changed: true, removed: ['fuel'] })
  })
  it('menu ditambah: berubah tanpa yang hilang', () => {
    expect(compareMenuKeys(['live'], ['live', 'fuel'])).toEqual({ changed: true, removed: [] })
  })
  it('urutan beda isi sama: tidak berubah', () => {
    expect(compareMenuKeys(['fuel', 'live'], ['live', 'fuel'])).toEqual({ changed: false, removed: [] })
  })
})

describe('mergeRevoked', () => {
  it('gabungan dikurangi menu yang diberikan lagi', () => {
    expect(mergeRevoked(['fuel'], ['cameras'], ['fuel', 'live'])).toEqual(['cameras'])
  })
  it('tanpa duplikat', () => {
    expect(mergeRevoked(['fuel'], ['fuel'], ['live'])).toEqual(['fuel'])
  })
})

describe('deniedNotice', () => {
  it('pernah punya: revoked, tidak pernah: never', () => {
    expect(deniedNotice('fuel', ['fuel'])).toBe('revoked')
    expect(deniedNotice('access', [])).toBe('never')
  })
})

describe('kunci sessionStorage', () => {
  it('per site dan pengguna', () => {
    expect(ACCESS_SEEN_KEY('mbma', 'u1')).toBe('fms.access.mbma.u1')
    expect(ACCESS_REVOKED_KEY('mbma', 'u1')).toBe('fms.access.revoked.mbma.u1')
  })
})
