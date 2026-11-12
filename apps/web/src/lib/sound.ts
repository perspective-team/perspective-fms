'use client'

import { primeSpeech } from './speech'

/**
 * Suara alert lewat Web Audio (tanpa file). Browser baru mengizinkan audio setelah interaksi pertama,
 * jadi `unlock()` dipanggil dari klik tombol "Aktifkan suara". Docs: 06-design-system bagian 8.
 */
let ctx: AudioContext | null = null
const listeners = new Set<() => void>()

export function audioUnlocked(): boolean {
  return ctx?.state === 'running'
}

export async function unlock(): Promise<boolean> {
  try {
    ctx ??= new AudioContext()
    // tap yang sama membuka suara pemandu arah (Web Speech butuh interaksi pengguna)
    primeSpeech()
    if (ctx.state !== 'running') await ctx.resume()
    for (const l of listeners) l()
    return ctx.state === 'running'
  } catch {
    return false
  }
}

export function onUnlockChange(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

function tone(freq: number, start: number, dur: number, gain = 0.12, type: OscillatorType = 'sine') {
  if (!ctx) return
  const osc = ctx.createOscillator()
  const g = ctx.createGain()
  osc.type = type
  osc.frequency.value = freq
  const t0 = ctx.currentTime + start
  g.gain.setValueAtTime(0, t0)
  g.gain.linearRampToValueAtTime(gain, t0 + 0.01)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  osc.connect(g).connect(ctx.destination)
  osc.start(t0)
  osc.stop(t0 + dur + 0.02)
}

export type SoundKind = 'breakdown' | 'overspeed' | 'message' | 'order' | 'warning' | 'sign'

export function play(kind: SoundKind) {
  if (!audioUnlocked()) return
  switch (kind) {
    case 'breakdown':
      // dua nada 880/660 Hz x3
      for (let i = 0; i < 3; i++) {
        tone(880, i * 0.5, 0.2, 0.16, 'square')
        tone(660, i * 0.5 + 0.22, 0.2, 0.16, 'square')
      }
      return
    case 'overspeed':
      tone(1000, 0, 0.18, 0.14, 'square')
      return
    case 'warning':
      tone(740, 0, 0.18, 0.12)
      tone(740, 0.25, 0.18, 0.12)
      return
    case 'message':
    case 'order':
      tone(660, 0, 0.12, 0.08)
      tone(880, 0.14, 0.16, 0.08)
      return
    case 'sign':
      // rambu di depan: dua nada naik, lembut (bukan alarm)
      tone(784, 0, 0.12, 0.1, 'triangle')
      tone(1046, 0.14, 0.14, 0.1, 'triangle')
      return
  }
}
