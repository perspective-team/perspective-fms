import { expect, it } from 'vitest'
import { leaveTo } from './leave'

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
