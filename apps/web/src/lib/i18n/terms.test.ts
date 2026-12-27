import { expect, it } from 'vitest'
import { EN } from './en'

// Satu hal satu nama di layar (docs/06-design-system.md bagian 9). EN_DATA tidak ikut: isinya teks lama di database.
const OLD =
  /\b(road|speed|BBM|area front|titik muat|loading point|titik buang|area dumping|processor|antri|antrian|cuma|sesudah|impor|kinerja|performa|belum bisa dimuat|assignment)\b/i
/** Sengaja dibiarkan (Abel 27 Des), dan judul kolom Sebelum/Sesudah. */
const ALLOWED = /engsel road|^Sesudah\b/

it('teks layar tidak memakai istilah lama', () => {
  const bad = Object.keys(EN).filter((k) => OLD.test(k.replace(/\|[a-z]+$/, '')) && !ALLOWED.test(k))
  expect(bad).toEqual([])
})
