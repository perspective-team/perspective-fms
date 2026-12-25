import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { clearDrafts, readDraft, saveDraft } from './local'

const store = new Map<string, string>()
const openSite = (site: string) => vi.stubGlobal('window', { location: { pathname: `/${site}/tablet` } })
beforeEach(() => {
  store.clear()
  openSite('bka')
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  })
})
afterEach(() => vi.unstubAllGlobals())

it('draf bertahan sesudah halaman dimuat ulang, per site', () => {
  saveDraft('p2h', 7, { note: 'bunyi aneh' })
  expect(readDraft('p2h', 7)).toEqual({ note: 'bunyi aneh' })
  openSite('mbma')
  expect(readDraft('p2h', 7)).toBeNull()
  openSite('bka')
  expect(readDraft('p2h', 7)).not.toBeNull()
})

it('draf sesi lain tidak pernah dipakai dan langsung dibuang', () => {
  saveDraft('hm', 7, '1234,5')
  expect(readDraft('hm', 8)).toBeNull()
  expect(store.size).toBe(0)
})

it('terkirim atau sesi berakhir: semua draf hilang', () => {
  saveDraft('p2h', 7, {})
  saveDraft('hm', 7, '1')
  clearDrafts()
  expect(store.size).toBe(0)
})

it('penyimpanan rusak atau tidak tersedia: tidak melempar error', () => {
  store.set('fms.tablet.draft.p2h:bka', '{')
  expect(readDraft('p2h', 7)).toBeNull()
  vi.stubGlobal('localStorage', undefined)
  expect(() => saveDraft('p2h', 7, {})).not.toThrow()
  expect(readDraft('p2h', 7)).toBeNull()
})
