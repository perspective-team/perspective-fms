import { expect, it } from 'vitest'
import { switchTarget } from './site-switch'

it('halaman yang sama di site lain, detail unit ke daftar unit', () => {
  expect(switchTarget('wbn', '/mbma/alerts')).toBe('/wbn/alerts')
  expect(switchTarget('wbn', '/mbma/site/editor')).toBe('/wbn/site/editor')
  expect(switchTarget('wbn', '/mbma/units/DT-103')).toBe('/wbn/units')
  expect(switchTarget('wbn', '/mbma')).toBe('/wbn')
})
