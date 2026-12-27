import type { TabletAssignment } from '@fms/shared'
import { describe, expect, it } from 'vitest'
import { assignedByText, assignmentKey, assignmentToast, showAssignmentCard } from './assignment-view'

const base: TabletAssignment = {
  kind: 'none',
  fleetId: null,
  fleetName: null,
  loader: null,
  load: null,
  dump: null,
  material: null,
  target: null,
  assignedBy: null,
  assignedAt: null,
  acknowledgedAt: null,
}
const fleet = (id: string, name: string): TabletAssignment => ({
  ...base,
  kind: 'fleet',
  fleetId: id,
  fleetName: name,
})

describe('showAssignmentCard', () => {
  const ready = { st: 'standby' as const, rs: 'S06', pendingOrders: 0, startedLocally: false }
  it('siap (S06 atau S04), tanpa perintah, belum ditekan: tampil', () => {
    expect(showAssignmentCard(ready)).toBe(true)
    expect(showAssignmentCard({ ...ready, rs: 'S04' })).toBe(true)
  })
  it('standby alasan lain atau Operasi: tidak tampil', () => {
    expect(showAssignmentCard({ ...ready, rs: 'S12' })).toBe(false)
    expect(showAssignmentCard({ ...ready, st: 'operating', rs: null })).toBe(false)
    expect(showAssignmentCard({ ...ready, st: undefined, rs: undefined })).toBe(false)
  })
  it('ada perintah yang harus diakui: kartu perintah yang tampil', () => {
    expect(showAssignmentCard({ ...ready, pendingOrders: 1 })).toBe(false)
  })
  it('Mulai kerja baru ditekan: kartu langsung mengecil', () => {
    expect(showAssignmentCard({ ...ready, startedLocally: true })).toBe(false)
  })
})

describe('assignmentToast', () => {
  it('belum ada sebelumnya atau isi sama: tanpa toast', () => {
    expect(assignmentToast(undefined, fleet('F1', 'Fleet EX-01'))).toBeNull()
    expect(assignmentToast(fleet('F1', 'Fleet EX-01'), fleet('F1', 'Fleet EX-01'))).toBeNull()
  })
  it('pindah fleet atau fleet alat muat aktif: penugasan baru', () => {
    expect(assignmentToast(fleet('F1', 'Fleet EX-01'), fleet('F2', 'Fleet EX-02'))).toBe(
      'Penugasan baru: Fleet EX-02',
    )
    expect(
      assignmentToast(
        { ...base, fleetId: 'F5', fleetName: 'Fleet EX-05' },
        { ...base, kind: 'loader', fleetId: 'F5', fleetName: 'Fleet EX-05' },
      ),
    ).toBe('Penugasan baru: Fleet EX-05')
  })
  it('fleet dicabut: penugasan selesai', () => {
    expect(assignmentToast(fleet('F1', 'Fleet EX-01'), base)).toBe(
      'Penugasan selesai. Tunggu penugasan berikutnya.',
    )
  })
  it('kunci memakai jenis, fleet, dan tugas', () => {
    expect(assignmentKey({ ...base, kind: 'support', task: 'Perawatan jalan' })).toBe(
      'support||Perawatan jalan',
    )
  })
})

describe('assignedByText', () => {
  it('tanpa pengirim: penugasan awal shift', () => {
    expect(assignedByText({ assignedBy: null, assignedAt: null }, '2026-11-07T03:00:00Z')).toBe(
      'Penugasan awal shift',
    )
  })
  it('hari yang sama: nama dan jam; hari lain: dengan tanggal', () => {
    const a = { assignedBy: { id: 'u1', name: 'Rina' }, assignedAt: '2026-11-07T02:12:00Z' }
    expect(assignedByText(a, '2026-11-07T05:00:00Z')).toBe('Rina, 10.12.00')
    expect(assignedByText(a, '2026-11-08T01:00:00Z')).toBe('Rina, 7 Nov 10.12.00')
  })
})
