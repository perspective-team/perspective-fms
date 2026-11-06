import { TOAST_MAX, TOAST_MS } from '@fms/domain'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pushToast, type TabletToast, useTabletToasts } from './toasts'

const t = (id: string, over: Partial<TabletToast> = {}): TabletToast => ({
  id,
  kind: 'chat',
  title: `Toast ${id}`,
  at: 0,
  ...over,
})

describe('pushToast', () => {
  it('menaruh yang baru di depan dan membuang yang paling lama kalau lewat batas', () => {
    let list: TabletToast[] = []
    for (const id of ['a', 'b', 'c', 'd']) list = pushToast(list, t(id))
    expect(list).toHaveLength(TOAST_MAX)
    expect(list.map((x) => x.id)).toEqual(['d', 'c', 'b'])
  })

  it('id yang sama menggantikan toast lama, bukan menumpuk', () => {
    let list = pushToast([], t('a', { title: 'lama' }))
    list = pushToast(list, t('b'))
    list = pushToast(list, t('a', { title: 'baru' }))
    expect(list.map((x) => x.id)).toEqual(['a', 'b'])
    expect(list[0]?.title).toBe('baru')
  })

  it('batas bisa diatur', () => {
    const list = pushToast(pushToast([], t('a'), 1), t('b'), 1)
    expect(list.map((x) => x.id)).toEqual(['b'])
  })
})

describe('useTabletToasts', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    useTabletToasts.getState().clear()
  })
  afterEach(() => {
    useTabletToasts.getState().clear()
    vi.useRealTimers()
  })

  it('tetap terbuka di modal walau toast-nya dibuang', () => {
    const s = useTabletToasts.getState()
    s.push(t('a'))
    useTabletToasts.getState().openDetail('a')
    expect(useTabletToasts.getState().open?.id).toBe('a')
    useTabletToasts.getState().dismiss('a')
    expect(useTabletToasts.getState().items.find((x) => x.id === 'a')).toBeUndefined()
    expect(useTabletToasts.getState().open?.id).toBe('a')
    useTabletToasts.getState().closeDetail()
    expect(useTabletToasts.getState().open).toBeNull()
  })

  it('hilang sendiri setelah TOAST_MS dan tidak menutup modal yang terbuka', () => {
    useTabletToasts.getState().push(t('a'))
    useTabletToasts.getState().push(t('b'))
    useTabletToasts.getState().openDetail('b')
    vi.advanceTimersByTime(TOAST_MS - 1)
    expect(useTabletToasts.getState().items.map((x) => x.id)).toContain('a')
    vi.advanceTimersByTime(1)
    expect(useTabletToasts.getState().items).toHaveLength(0)
    expect(useTabletToasts.getState().open?.id).toBe('b')
  })

  it('toast yang digantikan id yang sama dapat hitung mundur baru', () => {
    useTabletToasts.getState().push(t('a'))
    vi.advanceTimersByTime(TOAST_MS - 100)
    useTabletToasts.getState().push(t('a', { title: 'baru' }))
    vi.advanceTimersByTime(200)
    expect(useTabletToasts.getState().items).toHaveLength(1)
    vi.advanceTimersByTime(TOAST_MS)
    expect(useTabletToasts.getState().items).toHaveLength(0)
  })

  it('toast yang terbuang karena batas tidak meninggalkan timer yang menghapus toast baru', () => {
    for (const id of ['a', 'b', 'c', 'd']) useTabletToasts.getState().push(t(id))
    expect(useTabletToasts.getState().items.map((x) => x.id)).toEqual(['d', 'c', 'b'])
    vi.advanceTimersByTime(TOAST_MS)
    expect(useTabletToasts.getState().items).toHaveLength(0)
  })
})
