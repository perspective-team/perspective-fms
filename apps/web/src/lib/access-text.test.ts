import { setLocaleResolver } from '@fms/domain'
import { afterEach, describe, expect, it } from 'vitest'
import { changeText, historyLines, issueText, roleLabel } from './access-text'

afterEach(() => setLocaleResolver(() => 'id'))

describe('changeText', () => {
  it('tambah, hapus, dan halaman awal', () => {
    expect(
      changeText({
        roleId: 'safety',
        added: ['fuel'],
        removed: ['cameras'],
        homeFrom: 'live',
        homeTo: 'safety',
      }),
    ).toBe('Safety: tambah Fuel, hapus Kamera; halaman awal jadi Safety')
  })

  it('daftar tambah digabung', () => {
    expect(
      changeText({
        roleId: 'safety',
        added: ['fuel', 'cameras'],
        removed: [],
        homeFrom: 'live',
        homeTo: 'live',
      }),
    ).toBe('Safety: tambah Fuel dan Kamera')
  })

  it('halaman awal pindah otomatis', () => {
    expect(
      changeText({
        roleId: 'safety',
        added: [],
        removed: ['live'],
        homeFrom: 'live',
        homeTo: 'alerts',
        homeAuto: true,
      }),
    ).toBe('Safety: hapus Peta Live; halaman awal pindah otomatis ke Alert Center')
  })

  it('bahasa Inggris', () => {
    setLocaleResolver(() => 'en')
    expect(
      changeText({
        roleId: 'safety',
        added: ['fuel'],
        removed: ['cameras'],
        homeFrom: 'live',
        homeTo: 'safety',
      }),
    ).toBe('Safety: add Fuel, remove Cameras; home page becomes Safety')
  })
})

describe('role buatan sendiri', () => {
  it('nama role: bawaan diterjemahkan, custom pakai nama, tanpa nama pakai id', () => {
    setLocaleResolver(() => 'en')
    expect(roleLabel('manager', 'x')).toBe('Management')
    expect(roleLabel('c_1', 'Pengawas')).toBe('Pengawas')
    expect(roleLabel('c_1')).toBe('c_1')
  })

  it('nama tampil di perubahan dan masalah', () => {
    const c = { added: ['fuel' as const], removed: [], homeFrom: 'live' as const, homeTo: 'live' as const }
    expect(changeText({ roleId: 'c_1', roleName: 'Pengawas', ...c })).toBe('Pengawas: tambah Fuel')
    expect(issueText({ roleId: 'c_1', code: 'no_menu' }, 'Pengawas')).toBe(
      'Pengawas: pilih minimal satu menu.',
    )
    expect(issueText({ roleId: 'c_x', code: 'unknown_role' })).toBe(
      'Role c_x sudah tidak ada. Muat ulang lalu coba lagi.',
    )
  })
})

describe('historyLines', () => {
  it('aksi role memakai nama role, perubahan menu satu baris per role', () => {
    const role = { roleName: 'Pengawas', changes: [] }
    expect(historyLines({ action: 'role_create', ...role })).toEqual(['Role Pengawas dibuat'])
    expect(historyLines({ action: 'role_delete', ...role })).toEqual(['Role Pengawas dihapus'])
    const c = { added: ['fuel' as const], removed: [], homeFrom: 'live' as const, homeTo: 'live' as const }
    const changes = [
      { roleId: 'safety', ...c },
      { roleId: 'c_1', roleName: 'Pengawas', ...c },
    ]
    expect(historyLines({ action: 'access_update', roleName: null, changes })).toEqual([
      'Safety: tambah Fuel',
      'Pengawas: tambah Fuel',
    ])
  })
})

describe('issueText', () => {
  it('pesan per kode', () => {
    expect(issueText({ roleId: 'safety', code: 'no_menu' })).toBe('Safety: pilih minimal satu menu.')
    expect(issueText({ roleId: 'safety', code: 'home_not_checked' })).toBe(
      'Safety: halaman awal harus menu yang dicentang.',
    )
    expect(issueText({ roleId: 'safety', code: 'locked_key', key: 'access' })).toBe(
      'Safety: menu Hak akses khusus Admin, Admin pusat, dan Developer.',
    )
    expect(issueText({ roleId: 'admin', code: 'locked_key', key: 'activity' })).toBe(
      'Admin: menu Log aktivitas khusus Developer.',
    )
    expect(issueText({ roleId: 'developer', code: 'full_access_role' })).toBe(
      'Developer selalu punya semua akses dan tidak bisa diubah.',
    )
    expect(issueText({ roleId: 'safety', code: 'duplicate_role' })).toBe(
      'Safety dikirim dua kali. Muat ulang lalu coba lagi.',
    )
  })
})
