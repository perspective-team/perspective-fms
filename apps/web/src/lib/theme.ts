'use client'

import { useSyncExternalStore } from 'react'

/** Tema control room (gelap default, terang pilihan), diingat per browser. Tablet mengatur temanya sendiri. */
export type Theme = 'dark' | 'light'
export const THEME_KEY = 'fms:theme'

export function storedTheme(): Theme {
  try {
    return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

export function setTheme(t: Theme) {
  try {
    localStorage.setItem(THEME_KEY, t)
  } catch {}
  document.documentElement.dataset.theme = t
}

/**
 * Dipasang di <head> sebelum render supaya tidak berkedip gelap dulu. `/tablet` dilewati (tema dari shift).
 * Softcopy P2H selalu terang: dibuka di HP di luar ruangan dan dicetak.
 * String, bukan fungsi, karena dijalankan sebagai inline script.
 */
export const THEME_BOOT_SCRIPT = `try{if(/\\/p2h-doc\\//.test(location.pathname)||!/^\\/(?:[a-z][a-z0-9]{1,15}\\/)?tablet(?:\\/|$)/.test(location.pathname)&&localStorage.getItem('${THEME_KEY}')==='light')document.documentElement.dataset.theme='light'}catch(e){}`

function subscribe(cb: () => void) {
  const mo = new MutationObserver(cb)
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  return () => mo.disconnect()
}

/** Tema aktif di <html>; grafik & peta memakainya untuk membaca ulang token warna saat tema berganti. */
export function useTheme(): Theme {
  return useSyncExternalStore(
    subscribe,
    () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'),
    () => 'dark',
  )
}
