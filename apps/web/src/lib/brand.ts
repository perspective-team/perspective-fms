/** Merek aktif untuk klien (nama + URL logo), dari `data/brands/<id>/brand.json` lewat layout akar. */
export type LogoLite = { onDark: string; onLight: string; ratio: number }
export type BrandIntro = { kind: string; colors: Record<string, string> }
export type BrandLite = {
  id: string
  name: string
  short: string
  mark: LogoLite
  logo: LogoLite
  full: LogoLite
  /** animasi pembuka login/tablet (components/brand/intro.tsx), null = tanpa animasi */
  intro: BrandIntro | null
}

const btp = (f: string) => `/api/brand/${f}?v=btp`

/** Cadangan kalau komponen dirender di luar BrandProvider (tes, Storybook): merek bawaan BTP. */
export const DEFAULT_BRAND_LITE: BrandLite = {
  id: 'btp',
  name: 'Beyond The Pit',
  short: 'BTP',
  mark: { onDark: btp('logo-on-dark.svg'), onLight: btp('logo-on-light.svg'), ratio: 655 / 342 },
  logo: { onDark: btp('logo-on-dark.svg'), onLight: btp('logo-on-light.svg'), ratio: 655 / 342 },
  full: { onDark: btp('full-on-dark.svg'), onLight: btp('full-on-light.svg'), ratio: 643 / 75 },
  intro: null,
}

/**
 * Skrip boot (di <head>, sebelum halaman tergambar) untuk animasi pembuka merek: cuma di /login dan /tablet,
 * sekali per tab browser (sessionStorage), tidak saat mode capture atau prefers-reduced-motion. Logout lalu
 * kembali ke login di tab yang sama tidak memutar lagi. Hasilnya `<html data-intro="1">` (lihat intro.tsx).
 */
export const INTRO_BOOT_SCRIPT = `(function(){try{var p=location.pathname;if(p!=='/login'&&!/^\\/(?:[a-z][a-z0-9]{1,15}\\/)?tablet(?:\\/|$)/.test(p))return;if(/[?&]capture=1/.test(location.search)||sessionStorage.getItem('fms.capture')==='1')return;if(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;if(sessionStorage.getItem('fms.intro'))return;sessionStorage.setItem('fms.intro','1');document.documentElement.dataset.intro='1'}catch(e){}})()`
