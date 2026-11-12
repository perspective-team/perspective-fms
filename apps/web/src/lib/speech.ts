'use client'

import { useSyncExternalStore } from 'react'
import { currentLocale } from '@/lib/i18n'

/**
 * Suara pemandu arah tablet lewat Web Speech. Tidak pernah melempar: browser tanpa `speechSynthesis`, tanpa suara
 * bahasa aktif, atau error = 'unavailable' (pemanggil membunyikan nada). Bisu disimpan per perangkat.
 * Docs: 06-design-system bagian 8.
 */
const KEY = 'fms.tablet.voice'
const listeners = new Set<() => void>()
/** bisu saat localStorage tidak tersedia (null = ikut localStorage) */
let memMuted: boolean | null = null

export type SpeakResult = 'spoken' | 'muted' | 'unavailable'

const synth = (): SpeechSynthesis | null =>
  typeof globalThis.speechSynthesis !== 'undefined' &&
  typeof globalThis.SpeechSynthesisUtterance !== 'undefined'
    ? globalThis.speechSynthesis
    : null

export function voiceMuted(): boolean {
  try {
    return localStorage.getItem(KEY) === 'off'
  } catch {
    return false
  }
}

export function setVoiceMuted(muted: boolean): void {
  try {
    localStorage.setItem(KEY, muted ? 'off' : 'on')
    memMuted = null
  } catch {
    // penyimpanan tidak tersedia: bisu cuma berlaku sampai halaman dimuat ulang
    memMuted = muted
  }
  if (muted) synth()?.cancel()
  for (const l of listeners) l()
}

const mutedNow = () => memMuted ?? voiceMuted()

/** [bisu, ubah] untuk tombol di kartu arahan. */
export function useVoiceMuted(): [boolean, (muted: boolean) => void] {
  const muted = useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    mutedNow,
    () => false,
  )
  return [muted, setVoiceMuted]
}

/** Ucapkan teks di bahasa aktif (ucapan sebelumnya dipotong). */
export function speak(text: string): SpeakResult {
  if (mutedNow()) return 'muted'
  const s = synth()
  if (!s) return 'unavailable'
  try {
    const lang = currentLocale() === 'en' ? 'en-US' : 'id-ID'
    const prefix = lang.slice(0, 2)
    const voices = s.getVoices()
    // daftar suara kosong = belum dimuat browser: coba saja dengan `lang`
    const voice = voices.find((v) => v.lang.toLowerCase().startsWith(prefix)) ?? null
    if (voices.length > 0 && !voice) return 'unavailable'
    const u = new SpeechSynthesisUtterance(text)
    u.lang = lang
    u.voice = voice
    s.cancel()
    s.speak(u)
    return 'spoken'
  } catch {
    return 'unavailable'
  }
}

/** Dipanggil dari tap "Aktifkan suara" (`unlock()`): ucapan kosong supaya browser HP mengizinkan suara berikutnya. */
export function primeSpeech(): void {
  const s = synth()
  if (!s) return
  try {
    const u = new SpeechSynthesisUtterance('')
    u.volume = 0
    s.speak(u)
  } catch {
    // tidak didukung: arahan tetap tampil sebagai teks
  }
}
