import { TOAST_MAX, TOAST_MS } from '@fms/domain'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { autoCloseMs, pushToast, type TabletToast, useTabletToasts } from './toasts'

const t = (id: string, over: Partial<TabletToast> = {}): TabletToast => ({
  id,
  // chat sengaja bukan bawaan: pesan dispatcher satu-satunya yang tidak tertutup sendiri
  kind: 'zone',
  title: `Toast ${id}`,
  at: 0,
  ...over,
})

const ids = () => useTabletToasts.getState().items.map((x) => x.id)

describe('pushToast', () => {
  it('menaruh yang baru di depan dan membuang yang paling lama kalau lewat batas', () => {
    let list: TabletToast[] = []
    for (const id of ['a', 'b', 'c', 'd']) list = pushToast(list, t(id))
    expect(list).toHaveLength(TOAST_MAX)
    expect(list.map((x) => x.id)).toEqual(['d', 'c', 'b'])
  })

  it('id yang sama menggantikan yang lama, bukan menumpuk', () => {
    let list = pushToast([], t('a', { title: 'lama' }))
    list = pushToast(list, t('b'))
    list = pushToast(list, t('a', { title: 'baru' }))
    expect(list.map((x) => x.id)).toEqual(['a', 'b'])
    expect(list[0]?.title).toBe('baru')
  })

  it('lewat batas: pesan dispatcher tidak pernah dibuang, yang dibuang notifikasi lain paling lama', () => {
    let list: TabletToast[] = []
    list = pushToast(list, t('c1', { kind: 'chat' }))
    for (const id of ['a', 'b', 'c']) list = pushToast(list, t(id))
    expect(list.map((x) => x.id)).toEqual(['c', 'b', 'c1'])
    list = pushToast(pushToast(list, t('c2', { kind: 'chat' })), t('c3', { kind: 'chat' }))
    expect(list.map((x) => x.id)).toEqual(['c3', 'c2', 'c1'])
  })

  it('chat menunggu operator, jenis lain 5 detik', () => {
    expect(autoCloseMs('chat')).toBeNull()
    expect(autoCloseMs('zone')).toBe(TOAST_MS)
    expect(TOAST_MS).toBe(5000)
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

  it('modal terdepan tertutup sendiri setelah TOAST_MS, lalu yang berikutnya mulai hitung mundurnya sendiri', () => {
    useTabletToasts.getState().push(t('a'))
    useTabletToasts.getState().push(t('b'))
    expect(ids()).toEqual(['b', 'a'])
    vi.advanceTimersByTime(TOAST_MS - 1)
    expect(ids()).toEqual(['b', 'a'])
    vi.advanceTimersByTime(1)
    expect(ids()).toEqual(['a'])
    // a menunggu di antrean selama b tampil: hitung mundurnya baru mulai sekarang
    vi.advanceTimersByTime(TOAST_MS - 1)
    expect(ids()).toEqual(['a'])
    vi.advanceTimersByTime(1)
    expect(ids()).toEqual([])
  })

  it('isi baru dengan id sama dapat hitung mundur baru', () => {
    useTabletToasts.getState().push(t('a'))
    vi.advanceTimersByTime(TOAST_MS - 100)
    useTabletToasts.getState().push(t('a', { title: 'baru', at: 1 }))
    vi.advanceTimersByTime(200)
    expect(ids()).toEqual(['a'])
    vi.advanceTimersByTime(TOAST_MS)
    expect(ids()).toEqual([])
  })

  it('pesan dispatcher tidak hilang sendiri, menunggu ditutup', () => {
    useTabletToasts.getState().push(t('a', { kind: 'chat' }))
    vi.advanceTimersByTime(TOAST_MS * 3)
    expect(ids()).toEqual(['a'])
    useTabletToasts.getState().dismiss('a')
    expect(ids()).toEqual([])
  })

  it('notifikasi baru di depan chat tertutup sendiri, chat tetap menunggu di belakangnya', () => {
    useTabletToasts.getState().push(t('c', { kind: 'chat' }))
    useTabletToasts.getState().push(t('z'))
    vi.advanceTimersByTime(TOAST_MS)
    expect(ids()).toEqual(['c'])
    vi.advanceTimersByTime(TOAST_MS * 3)
    expect(ids()).toEqual(['c'])
  })

  it('ditutup manual sebelum waktunya: timer lama tidak menghapus modal berikutnya', () => {
    useTabletToasts.getState().push(t('a'))
    useTabletToasts.getState().push(t('b'))
    vi.advanceTimersByTime(TOAST_MS - 100)
    useTabletToasts.getState().dismiss('b')
    vi.advanceTimersByTime(200)
    expect(ids()).toEqual(['a'])
  })
})
