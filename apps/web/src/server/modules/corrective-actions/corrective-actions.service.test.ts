// Tindakan perbaikan: baseline dihitung server dari periode Ringkasan, status selesai mengisi done_at,
// peningkatan per 24 jam. Repository di-mock (tanpa DB).
import { INITIAL_SCHEDULE, setShiftSchedule } from '@fms/domain'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActionRow } from './corrective-actions.repository'

vi.mock('server-only', () => ({}))

const rows = new Map<number, ActionRow>()
const hours = vi.fn(async (_key: string, _from: Date, _to: Date) => 3)
const name = vi.fn(async (key: string) => (key === 'dc:D01' ? 'Antri muat' : null))

vi.mock('../reports/reports.repository', () => ({
  problemHours: (key: string, from: Date, to: Date) => hours(key, from, to),
  problemName: (key: string) => name(key),
}))
vi.mock('./corrective-actions.repository', () => ({
  list: async () => [...rows.values()],
  find: async (id: number) => rows.get(id) ?? null,
  insert: async (a: Record<string, unknown>) => {
    const id = rows.size + 1
    rows.set(id, {
      ...(a as Omit<ActionRow, 'id'>),
      id,
      status: 'open',
      createdByName: 'Manager',
      createdAt: a.at as Date,
      updatedAt: a.at as Date,
      doneAt: null,
    } as ActionRow)
    return id
  },
  // tiruan UPDATE di repository: cuma kolom yang dikirim, done_at diisi sekali / dikosongkan saat dibuka lagi
  update: async (id: number, a: Partial<ActionRow>, at: Date) => {
    const cur = rows.get(id)
    if (!cur) return false
    const status = a.status ?? cur.status
    const doneAt = status === 'done' ? (cur.doneAt ?? at) : null
    rows.set(id, { ...cur, ...a, status, doneAt, updatedAt: at })
    return true
  },
}))

const service = await import('./corrective-actions.service')

// 08.00 WITA, shift siang mulai 06.00 WITA (22.00 UTC hari sebelumnya)
const NOW = new Date('2026-11-14T00:00:00Z')
const base = {
  period: 'shift' as const,
  problemKey: 'dc:D01',
  title: 'Tambah loader cadangan',
  pic: 'Budi',
  dueDate: '2026-11-20',
}

describe('tindakan perbaikan', () => {
  beforeEach(() => {
    rows.clear()
    hours.mockClear()
    setShiftSchedule(INITIAL_SCHEDULE)
  })

  it('baseline = jam kendala di periode yang dilihat saat dibuat', async () => {
    const a = await service.create(base, 'manager', NOW)
    const [key, from, to] = hours.mock.calls[0] ?? []
    expect(key).toBe('dc:D01')
    expect(to).toEqual(NOW)
    expect(a.baselineHours).toBe(3)
    expect(a.baselineWindowH).toBeCloseTo((NOW.getTime() - (from as Date).getTime()) / 3_600_000)
    expect(a.problemLabel).toBe('Antri muat')
    expect(a.status).toBe('open')
    expect(a.improvement.afterPerDay).toBeNull() // baru dibuat, jendela sesudah belum 1 jam
  })

  it('kendala yang tidak ada ditolak', async () => {
    await expect(service.create({ ...base, problemKey: 'dc:S03' }, 'manager', NOW)).rejects.toMatchObject({
      status: 400,
    })
  })

  it('selesai mengisi done_at sekali, dibuka lagi mengosongkan', async () => {
    const a = await service.create(base, 'manager', NOW)
    const later = new Date(NOW.getTime() + 48 * 3_600_000)
    const done = await service.update(a.id, { status: 'done' }, later)
    expect(done.doneAt).toBe(later.toISOString())
    const again = await service.update(a.id, { title: 'Judul baru' }, new Date(later.getTime() + 3_600_000))
    expect(again.doneAt).toBe(later.toISOString())
    expect(again.title).toBe('Judul baru')
    const reopened = await service.update(a.id, { status: 'in_progress' }, later)
    expect(reopened.doneAt).toBeNull()
  })

  it('peningkatan: jendela sesudah dari dibuat sampai selesai', async () => {
    const a = await service.create(base, 'manager', NOW)
    const later = new Date(NOW.getTime() + 24 * 3_600_000)
    hours.mockClear()
    const done = await service.update(a.id, { status: 'done' }, later)
    expect(done.afterWindowH).toBe(24)
    expect(done.afterHours).toBe(3)
    expect(hours).toHaveBeenLastCalledWith('dc:D01', NOW, later)
    expect(done.improvement.afterPerDay).toBe(3)
  })

  it('id tidak ada = 404', async () => {
    await expect(service.update(99, { status: 'done' }, NOW)).rejects.toMatchObject({ status: 404 })
  })
})
