import { describe, expect, it } from 'vitest'
import { emptyHistory, historyKey, record, redo, undo } from './history'

describe('riwayat undo/redo', () => {
  it('undo mengembalikan keadaan sebelum langkah, redo memajukan lagi', () => {
    let h = emptyHistory<string>()
    h = record(h, 'a') // a -> b
    h = record(h, 'b') // b -> c
    const u1 = undo(h, 'c')
    expect(u1?.value).toBe('b')
    const u2 = undo(u1?.h ?? h, 'b')
    expect(u2?.value).toBe('a')
    expect(undo(u2?.h ?? h, 'a')).toBeNull()
    const r1 = redo(u2?.h ?? h, 'a')
    expect(r1?.value).toBe('b')
    const r2 = redo(r1?.h ?? h, 'b')
    expect(r2?.value).toBe('c')
    expect(redo(r2?.h ?? h, 'c')).toBeNull()
  })

  it('langkah baru sesudah undo menghanguskan redo; batas membuang yang paling lama', () => {
    let h = record(record(emptyHistory<number>(), 1), 2)
    h = undo(h, 3)?.h ?? h
    h = record(h, 2)
    expect(h.future).toEqual([])
    let big = emptyHistory<number>()
    for (let i = 0; i < 5; i++) big = record(big, i, 3)
    expect(big.past).toEqual([2, 3, 4])
  })

  it('tombol: Ctrl/Cmd+Z undo, +Shift atau Ctrl+Y redo, Alt dan huruf lain tidak', () => {
    const k = (
      key: string,
      o: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }>,
    ) => historyKey({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...o })
    expect(k('z', { ctrlKey: true })).toBe('undo')
    expect(k('z', { metaKey: true })).toBe('undo')
    expect(k('Z', { metaKey: true, shiftKey: true })).toBe('redo')
    expect(k('y', { ctrlKey: true })).toBe('redo')
    expect(k('z', {})).toBeNull()
    expect(k('z', { ctrlKey: true, altKey: true })).toBeNull()
    expect(k('x', { ctrlKey: true })).toBeNull()
  })
})
