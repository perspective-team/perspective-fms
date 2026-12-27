import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

// Tampilan kalender, jam, dan daftar bawaan browser tidak bisa mengikuti gaya aplikasi.
it('tidak ada kalender, jam, atau <select> bawaan browser: pakai DateField, TimeField, SearchSelect', () => {
  const root = join(import.meta.dirname, '..')
  const files = globSync('**/*.tsx', { cwd: root })
  expect(files.length).toBeGreaterThan(100)
  const native = /type=["'{]+(date|time|datetime-local|month|week)\b|^\s*<select\b/m
  expect(files.filter((f) => native.test(readFileSync(join(root, f), 'utf8')))).toEqual([])
})
