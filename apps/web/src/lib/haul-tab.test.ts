import { describe, expect, it } from 'vitest'
import { haulTabs, pickHaulTab } from './haul-tab'

describe('tab jenis hauling', () => {
  it('site tanpa area terklasifikasi: tanpa tab, isi = seluruh site', () => {
    expect(haulTabs([])).toEqual([])
    expect(pickHaulTab('internal', [])).toBe('all')
  })
  it('tab cuma jenis yang dipakai site, plus Semua di ujung', () => {
    expect(haulTabs(['internal', 'external'])).toEqual(['internal', 'external', 'all'])
    expect(haulTabs(['external'])).toEqual(['external', 'all'])
  })
  it('tab dari URL; kosong atau tidak dikenal = tab pertama', () => {
    expect(pickHaulTab('external', ['internal', 'external'])).toBe('external')
    expect(pickHaulTab('all', ['internal', 'external'])).toBe('all')
    expect(pickHaulTab(null, ['internal', 'external'])).toBe('internal')
    expect(pickHaulTab('internal', ['external'])).toBe('external')
  })
})
