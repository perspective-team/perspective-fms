import { expect, it } from 'vitest'
import { passwordProblem, USERNAME_RE } from './password'

it('password: minimal 12 karakter, maksimal 72 byte', () => {
  expect(passwordProblem('a'.repeat(11))).toBe('minimal 12 karakter')
  expect(passwordProblem('a'.repeat(12))).toBeNull()
  expect(passwordProblem('a'.repeat(72))).toBeNull()
  expect(passwordProblem('a'.repeat(73))).toBe('maksimal 72 byte')
  // 2 byte per huruf: 36 huruf masih muat, 37 tidak
  expect(passwordProblem('é'.repeat(36))).toBeNull()
  expect(passwordProblem('é'.repeat(37))).toBe('maksimal 72 byte')
})

it('username: 3 sampai 32 huruf kecil, angka, titik, garis bawah, strip', () => {
  for (const ok of ['abc', 'budi.s_1-a', 'a'.repeat(32)]) expect(USERNAME_RE.test(ok), ok).toBe(true)
  for (const no of ['ab', 'Budi', 'a b c', 'a'.repeat(33), 'abc\n'])
    expect(USERNAME_RE.test(no), no).toBe(false)
})
