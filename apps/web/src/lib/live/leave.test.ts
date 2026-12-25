import { expect, it } from 'vitest'
import { leaveTo, roleChanged } from './leave'

const me = (mustChangePassword: boolean, ...ids: string[]) => ({
  data: { mustChangePassword, sites: ids.map((id) => ({ id })) },
})

it('stream tertutup: pindah halaman cuma kalau aksesnya memang berubah', () => {
  expect(leaveTo(401, null, 'mbma')).toBe('/login')
  expect(leaveTo(200, me(true), 'mbma')).toBe('/password')
  expect(leaveTo(200, me(false, 'wbn'), 'mbma')).toBe('/')
  expect(leaveTo(200, me(false, 'mbma', 'wbn'), 'mbma')).toBeNull()
})

it('server atau jaringan bermasalah: tetap di halaman, sambung ulang', () => {
  expect(leaveTo(undefined, null, 'mbma')).toBeNull()
  expect(leaveTo(500, { error: { code: 'INTERNAL' } } as object, 'mbma')).toBeNull()
  expect(leaveTo(200, null, 'mbma')).toBeNull()
})

it('role berubah: cuma kalau jawabannya menyebut role lain untuk site ini', () => {
  const at = (...sites: { id: string; roleId: string }[]) => ({ data: { mustChangePassword: false, sites } })
  const wbn = { id: 'wbn', roleId: 'admin' }
  expect(roleChanged(at(wbn, { id: 'mbma', roleId: 'owner' }), 'mbma', 'dispatcher')).toBe(true)
  expect(roleChanged(at(wbn, { id: 'mbma', roleId: 'dispatcher' }), 'mbma', 'dispatcher')).toBe(false)
  // gagal dibaca atau site-nya tidak ada: jangan muat ulang, isian yang belum disimpan bisa hilang
  expect(roleChanged(null, 'mbma', 'dispatcher')).toBe(false)
  expect(roleChanged(at(wbn), 'mbma', 'dispatcher')).toBe(false)
})
