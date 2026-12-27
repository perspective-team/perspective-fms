import { setLocaleResolver } from '@fms/domain'
import { afterEach, expect, it } from 'vitest'
import { dataAge } from './data-age'

afterEach(() => setLocaleResolver(() => 'id'))

it('menit, jam, lalu hari, dibulatkan ke bawah', () => {
  expect(dataAge(121)).toBe('Data terakhir 2 menit lalu')
  expect(dataAge(840)).toBe('Data terakhir 14 menit lalu')
  expect(dataAge(3_599)).toBe('Data terakhir 59 menit lalu')
  expect(dataAge(3_600)).toBe('Data terakhir 1 jam lalu')
  expect(dataAge(48 * 3_600 - 1)).toBe('Data terakhir 47 jam lalu')
  expect(dataAge(48 * 3_600)).toBe('Data terakhir 2 hari lalu')
  setLocaleResolver(() => 'en')
  expect(dataAge(840)).toBe('Last data 14 min ago')
})
