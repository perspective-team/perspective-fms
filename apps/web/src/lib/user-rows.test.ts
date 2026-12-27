import type { UserAdminRow, UsersData } from '@fms/shared'
import { expect, it } from 'vitest'
import { sortRows } from './report-table'
import { userRows } from './user-rows'

const user = (id: string, over: Partial<UserAdminRow> = {}): UserAdminRow => ({
  id,
  fullName: id,
  title: null,
  isActive: true,
  globalRole: null,
  isDemo: false,
  mustChangePassword: false,
  grants: [],
  otherSites: false,
  denied: {},
  ...over,
})
const data: UsersData = {
  me: { id: 'dev', globalRole: 'developer', canEdit: true },
  sites: [
    { id: 'wbn', name: 'WBN' },
    { id: 'mbma', name: 'MBMA' },
  ],
  roles: [{ id: 'c_shift', name: 'Kepala shift' }],
  users: [
    user('budi.s', {
      fullName: 'Budi S.',
      grants: [
        { siteId: 'wbn', roleId: 'manager', isActive: true },
        { siteId: 'mbma', roleId: 'c_shift', isActive: false },
      ],
    }),
    user('dev', { globalRole: 'developer' }),
    user('kosong', { title: 'Staf gudang' }),
    user('sari', { isActive: false, grants: [{ siteId: 'mbma', roleId: 'dispatcher', isActive: true }] }),
  ],
}
const ids = (f: Partial<Parameters<typeof userRows>[1]>) =>
  userRows(data, { q: '', site: '', status: '', ...f }).map((r) => r.user.id)

it('cari di nama, username, dan jabatan', () => {
  expect(ids({ q: 'budi' })).toEqual(['budi.s'])
  expect(ids({ q: 'GUDANG' })).toEqual(['kosong'])
})

it('saring site: akses nonaktif dan role global ikut, akun tanpa akses tidak', () => {
  expect(ids({ site: 'mbma' })).toEqual(['budi.s', 'dev', 'sari'])
  expect(ids({ site: 'wbn', status: 'active' })).toEqual(['budi.s', 'dev'])
  expect(ids({ status: 'inactive' })).toEqual(['sari'])
})

it('teks akses memakai nama role, dan akun tanpa akses selalu paling bawah saat diurut', () => {
  const rows = userRows(data, { q: '', site: '', status: '' })
  expect(rows[0]?.access).toBe('WBN: Manajemen MBMA: Kepala shift')
  expect(rows[1]?.access).toBe('Developer, semua site')
  for (const dir of ['asc', 'desc'] as const)
    expect(sortRows(rows, { key: 'access', dir }).at(-1)?.user.id).toBe('kosong')
})
