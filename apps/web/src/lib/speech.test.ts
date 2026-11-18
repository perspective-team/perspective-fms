import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setActiveLocale } from '@/lib/i18n'
import { setVoiceMuted, speak, voiceMuted } from './speech'

type G = Record<string, unknown>
const g = globalThis as unknown as G

function stubSpeech(voices: { lang: string }[] = []) {
  const spoken: { text: string; lang: string; voice: unknown }[] = []
  g.SpeechSynthesisUtterance = class {
    lang = ''
    voice: unknown = null
    volume = 1
    constructor(public text: string) {}
  }
  g.speechSynthesis = {
    cancel() {},
    getVoices: () => voices,
    speak(u: { text: string; lang: string; voice: unknown }) {
      spoken.push({ text: u.text, lang: u.lang, voice: u.voice })
    },
  }
  return spoken
}

beforeEach(() => {
  const store = new Map<string, string>()
  g.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  }
})

afterEach(() => {
  delete g.speechSynthesis
  delete g.SpeechSynthesisUtterance
  delete g.localStorage
  setActiveLocale('id')
})

describe('speak', () => {
  it('speak tanpa speechSynthesis tidak melempar', () => {
    expect(speak('Belok kiri sekarang')).toBe('unavailable')
  })

  it('speechSynthesis melempar: unavailable, tidak melempar', () => {
    stubSpeech()
    ;(g.speechSynthesis as G).speak = () => {
      throw new Error('boom')
    }
    expect(speak('x')).toBe('unavailable')
  })

  it('bahasa Indonesia: lang id-ID', () => {
    const spoken = stubSpeech()
    expect(speak('Belok kiri sekarang')).toBe('spoken')
    expect(spoken).toEqual([{ text: 'Belok kiri sekarang', lang: 'id-ID', voice: null }])
  })

  it('bahasa EN: lang en-US', () => {
    const spoken = stubSpeech()
    setActiveLocale('en')
    speak('Turn left now')
    expect(spoken[0]?.lang).toBe('en-US')
  })

  it('daftar suara ada tapi tanpa bahasa itu: unavailable', () => {
    const spoken = stubSpeech([{ lang: 'en-US' }])
    expect(speak('Belok kiri sekarang')).toBe('unavailable')
    expect(spoken).toEqual([])
  })

  it('suara bahasa itu dipakai', () => {
    const id = { lang: 'id_ID' }
    const spoken = stubSpeech([{ lang: 'en-US' }, id])
    expect(speak('Belok kiri sekarang')).toBe('spoken')
    expect(spoken[0]?.voice).toBe(id)
  })

  it('bisu: muted, tidak bicara, disimpan', () => {
    const spoken = stubSpeech()
    setVoiceMuted(true)
    expect(voiceMuted()).toBe(true)
    expect(speak('x')).toBe('muted')
    expect(spoken).toEqual([])
    setVoiceMuted(false)
    expect(voiceMuted()).toBe(false)
  })

  it('localStorage tidak tersedia: tidak bisu, tidak melempar', () => {
    g.localStorage = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(voiceMuted()).toBe(false)
    expect(() => setVoiceMuted(true)).not.toThrow()
  })
})
