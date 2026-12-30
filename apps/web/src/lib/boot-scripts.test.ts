import { afterEach, describe, expect, it, vi } from 'vitest'
import { INTRO_BOOT_SCRIPT } from './brand'
import { THEME_BOOT_SCRIPT } from './theme'

afterEach(() => vi.unstubAllGlobals())

/** Jalankan skrip boot di `pathname` dengan tema terang tersimpan, kembalikan `<html data-*>`. */
function boot(script: string, pathname: string): Record<string, string> {
  const dataset: Record<string, string> = {}
  vi.stubGlobal('location', { pathname, search: '' })
  vi.stubGlobal('localStorage', { getItem: () => 'light' })
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {} })
  vi.stubGlobal('window', {})
  vi.stubGlobal('document', { documentElement: { dataset } })
  new Function(script)()
  return dataset
}

describe('skrip boot mengenali tablet dengan dan tanpa awalan site', () => {
  it.each(['/tablet', '/tablet/x', '/mbma/tablet', '/mbma/tablet/'])('%s = tablet', (p) => {
    expect(boot(THEME_BOOT_SCRIPT, p)).toEqual({})
    expect(boot(INTRO_BOOT_SCRIPT, p)).toEqual({ intro: '1' })
  })

  it.each(['/live', '/mbma/live', '/mbma', '/a/b/tablet', '/tablets'])('%s = control room', (p) => {
    expect(boot(THEME_BOOT_SCRIPT, p)).toEqual({ theme: 'light' })
    expect(boot(INTRO_BOOT_SCRIPT, p)).toEqual({})
  })

  it('softcopy P2H selalu terang, juga di HP yang belum pernah membuka aplikasi', () => {
    const html: Record<string, string> = {}
    vi.stubGlobal('location', { pathname: '/mbma/p2h-doc/abc' })
    vi.stubGlobal('localStorage', { getItem: () => null })
    vi.stubGlobal('document', { documentElement: { dataset: html } })
    new Function(THEME_BOOT_SCRIPT)()
    expect(html).toEqual({ theme: 'light' })
  })

  it('animasi pembuka juga di /login', () => {
    expect(boot(INTRO_BOOT_SCRIPT, '/login')).toEqual({ intro: '1' })
  })
})
