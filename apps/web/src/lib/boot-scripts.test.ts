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

  it('animasi pembuka juga di /login', () => {
    expect(boot(INTRO_BOOT_SCRIPT, '/login')).toEqual({ intro: '1' })
  })
})
