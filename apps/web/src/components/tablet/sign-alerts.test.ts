import { describe, expect, it } from 'vitest'
import type { SignProps } from '@/lib/queries'
import { signToastFor } from './sign-alerts'

const sign = (p: Partial<SignProps>): SignProps => ({
  id: 'RS-0001',
  sign_type: 'sharp_curve',
  speed_limit_kmh: null,
  label: null,
  direction: 'both',
  bearing: null,
  segment_id: 'E02',
  road: 'HR-01',
  from_node: 'J1',
  to_node: 'J2',
  source: 'editor',
  is_active: true,
  ...p,
})

describe('signToastFor', () => {
  it('batas speed: angka batas dan jarak', () => {
    expect(signToastFor(sign({ sign_type: 'speed_limit', speed_limit_kmh: 20 }), 190).title).toBe(
      'Batas 20 km/jam dalam 190 m',
    )
  })
  it('jenis lain: nama jenis', () => {
    expect(signToastFor(sign({}), 190).title).toBe('Rambu 190 m: Tikungan tajam')
  })
  it('teks bebas: isi teksnya', () => {
    expect(signToastFor(sign({ sign_type: 'text', label: 'Awas longsor' }), 190).title).toBe(
      'Rambu 190 m: Awas longsor',
    )
  })
  it('jarak dibulatkan ke 10 m', () => {
    expect(signToastFor(sign({}), 187.4).title).toBe('Rambu 190 m: Tikungan tajam')
    expect(signToastFor(sign({}), 121).title).toBe('Rambu 120 m: Tikungan tajam')
  })
})
