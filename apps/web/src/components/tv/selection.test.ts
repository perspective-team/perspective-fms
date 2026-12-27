import { expect, it } from 'vitest'
import { fit, restore, rotate, type Selection, setCount, toggleSite } from './selection'

const ALL = ['a', 'b', 'c', 'd']
const on = (...ids: string[]): Selection => ({ on: ids, auto: false })

it('belum pernah memilih, simpanan rusak, atau site dicabut: kartu sebanyak mungkin', () => {
  for (const raw of [null, '', '{', 'null', '[]', '{"on":"a"}', '{"on":["x",3]}'])
    expect(fit(restore(raw), ALL)).toEqual(on('a', 'b', 'c'))
  expect(fit(restore('{"on":["c","x"],"auto":true}'), ALL)).toEqual({ on: ['c'], auto: true })
  expect(fit(on(), [])).toEqual(on())
})

it('jumlah kartu: menambah menurut urutan site, mengurangi dari belakang', () => {
  expect(setCount(on('c'), 2, ALL)).toEqual(on('a', 'c'))
  expect(setCount(on('a', 'c', 'd'), 1, ALL)).toEqual(on('a'))
  // semua site tampil: bergantian mati
  expect(setCount({ on: ['a'], auto: true }, 2, ['a', 'b'])).toEqual(on('a', 'b'))
})

it('klik site: satu kartu pindah, dua kartu tambah atau buang, penuh mengganti yang terakhir', () => {
  expect(toggleSite(on('a'), 'c', ALL)).toEqual(on('c'))
  expect(toggleSite(on('a'), 'a', ALL)).toEqual(on('a'))
  expect(toggleSite(on('a', 'c'), 'b', ALL)).toEqual(on('a', 'b', 'c'))
  expect(toggleSite(on('a', 'c'), 'a', ALL)).toEqual(on('c'))
  expect(toggleSite(on('a', 'b', 'c'), 'd', ALL)).toEqual(on('a', 'b', 'd'))
})

it('bergantian: semua site kebagian, jumlah kartu tetap', () => {
  const abc = ['a', 'b', 'c']
  const first = rotate({ on: ['a', 'b'], auto: true }, abc)
  const second = rotate(first, abc)
  expect([first.on, second.on, rotate(second, abc).on]).toEqual([
    ['c', 'a'],
    ['b', 'c'],
    ['a', 'b'],
  ])
})
