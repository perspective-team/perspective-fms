import { describe, expect, it } from 'vitest'
import { newClientId, nextDraftId } from './client-id'

describe('client id pesan', () => {
  it('32 karakter hex, beda tiap panggilan', () => {
    const a = newClientId()
    expect(a).toMatch(/^[0-9a-f]{32}$/)
    expect(newClientId()).not.toBe(a)
  })

  it('isi sama dipakai ulang (kirim ulang), isi lain dapat id baru', () => {
    let n = 0
    const make = () => `id${++n}`
    const a = nextDraftId(null, 'Q01|Saya sudah tiba', make)
    expect(nextDraftId(a, 'Q01|Saya sudah tiba', make)).toBe(a)
    expect(nextDraftId(a, '|halo', make)).toEqual({ key: '|halo', id: 'id2' })
  })
})
