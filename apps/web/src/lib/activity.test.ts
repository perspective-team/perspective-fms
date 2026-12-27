import { describe, expect, it } from 'vitest'
import {
  ACTIVITY_KINDS,
  actionLabel,
  activityDetail,
  dataEntries,
  deviceLabel,
  FILTER_KINDS,
  ipLabel,
  roleLabel,
} from './activity'

const CHROME_WIN =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const EDGE_WIN = `${CHROME_WIN} Edg/131.0.0.0`
const SAFARI_IPAD =
  'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
const FIREFOX_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.1; rv:132.0) Gecko/20100101 Firefox/132.0'
const CHROME_ANDROID =
  'Mozilla/5.0 (Linux; Android 14; SM-X200) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

describe('deviceLabel', () => {
  it('mengenali browser dan sistem operasi umum', () => {
    expect(deviceLabel(CHROME_WIN)).toBe('Chrome di Windows')
    expect(deviceLabel(EDGE_WIN)).toBe('Edge di Windows')
    expect(deviceLabel(SAFARI_IPAD)).toBe('Safari di iOS')
    expect(deviceLabel(FIREFOX_MAC)).toBe('Firefox di macOS')
    expect(deviceLabel(CHROME_ANDROID)).toBe('Chrome di Android')
  })

  it('kosong untuk data lama tanpa user agent, skrip dikenali', () => {
    expect(deviceLabel(null)).toBe('')
    expect(deviceLabel('')).toBe('')
    expect(deviceLabel('curl/8.4.0')).toBe('Skrip')
  })
})

describe('label log aktivitas', () => {
  it('aksi dikenal punya label, aksi baru tampil apa adanya', () => {
    expect(actionLabel('fleet_create')).toBe('Tambah fleet')
    expect(actionLabel('login_failed')).toBe('Percobaan masuk gagal')
    expect(actionLabel('aksi_baru')).toBe('aksi_baru')
    expect(actionLabel('role_delete')).toBe('Hapus role')
  })

  it('batas hauler per fleet: label dan angka lama ke baru', () => {
    expect(actionLabel('fleet_limit_update')).toBe('Ubah batas hauler per fleet')
    expect(
      activityDetail({
        kind: 'change',
        entity: 'site_setting',
        entityId: 'fleet_limit',
        data: { from: 60, to: 80 },
      }),
    ).toBe('60 jadi 80')
  })

  it('saklar Masuk cepat punya label, percobaan yang ditolaknya punya alasan', () => {
    expect(actionLabel('quick_login_update')).toBe('Ubah saklar Masuk cepat')
    const base = { kind: 'change' as const, entity: 'app_setting', entityId: 'quick_login' }
    expect(activityDetail({ ...base, data: { from: true, to: false } })).toBe('Dimatikan')
    expect(activityDetail({ ...base, data: { from: false, to: true } })).toBe('Dinyalakan')
    expect(
      activityDetail({
        kind: 'login_failed',
        entity: 'app_user',
        entityId: 'admin',
        data: { reason: 'quick_login_off', username: 'admin' },
      }),
    ).toBe('Masuk cepat dimatikan, username "admin"')
  })

  it('perubahan pengguna punya label, detailnya username', () => {
    for (const a of ['user_create', 'user_access', 'user_status', 'user_global_role', 'user_password_reset'])
      expect(actionLabel(a), a).not.toBe(a)
    expect(activityDetail({ kind: 'change', entity: 'account', entityId: 'budi.s', data: {} })).toBe('budi.s')
  })

  it('perubahan role menampilkan nama role, bukan id acaknya', () => {
    const row = { kind: 'change' as const, entity: 'role', entityId: 'c_1a2b3c4d' }
    expect(activityDetail({ ...row, data: { name: 'Pengawas' } })).toBe('Pengawas')
    const changes = [{ roleId: 'safety' }, { roleId: 'c_1a2b3c4d', roleName: 'Pengawas' }]
    expect(activityDetail({ ...row, entityId: 'safety,c_1a2b3c4d', data: { changes } })).toBe(
      'safety, Pengawas',
    )
    expect(activityDetail({ ...row, entity: 'fleet', entityId: 'F2', data: { name: 'Fleet 2' } })).toBe('F2')
  })

  it('filter Semua mencakup semua jenis, filter lain tidak tumpang tindih', () => {
    expect([...FILTER_KINDS.all]).toEqual([...ACTIVITY_KINDS])
    const parts = [FILTER_KINDS.auth, FILTER_KINDS.failed, FILTER_KINDS.change, FILTER_KINDS.tablet].flat()
    expect(new Set(parts).size).toBe(parts.length)
    expect(new Set(parts)).toEqual(new Set(ACTIVITY_KINDS))
  })

  it('IP direct = tidak diketahui, role operator tablet', () => {
    expect(ipLabel('direct')).toBe('Tidak diketahui')
    expect(ipLabel('10.0.0.5')).toBe('10.0.0.5')
    expect(ipLabel(null)).toBe('')
    expect(roleLabel('operator')).toBe('Operator')
    expect(roleLabel('manager')).toBe('Manajemen')
    expect(roleLabel(null)).toBe('')
  })
})

describe('activityDetail', () => {
  it('login gagal: alasan + username yang diketik', () => {
    expect(
      activityDetail({
        kind: 'login_failed',
        entity: 'app_user',
        entityId: null,
        data: { reason: 'wrong_password', username: 'dispatcher' },
      }),
    ).toBe('Password salah, username "dispatcher"')
  })

  it('tablet: unit, shift, HM; perubahan data: kode yang diubah', () => {
    expect(
      activityDetail({
        kind: 'tablet_in',
        entity: 'unit',
        entityId: 'DT-101',
        data: { shift: 'DS', hm: 1234.5 },
      }),
    ).toBe('DT-101, shift DS, HM 1234.5')
    expect(activityDetail({ kind: 'change', entity: 'fleet', entityId: 'F2', data: {} })).toBe('F2')
    expect(activityDetail({ kind: 'login', entity: 'app_user', entityId: 'admin', data: { ip: 'x' } })).toBe(
      '',
    )
  })

  it('rincian data tanpa ip/ua, objek jadi JSON', () => {
    expect(dataEntries({ ip: '1.2.3.4', ua: 'x', name: 'F1', truckIds: ['DT-1'] })).toEqual([
      ['name', 'F1'],
      ['truckIds', '["DT-1"]'],
    ])
  })
})
