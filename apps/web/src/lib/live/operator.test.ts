import { describe, expect, it } from 'vitest'
import { liveOperator } from './operator'

const names = new Map([['OPR-1001', 'Agus Setiawan']])

describe('liveOperator', () => {
  it('login + nama dikenal', () => {
    expect(liveOperator({ loggedIn: true, operatorId: 'OPR-1001', names, rosterName: 'Lain' })).toEqual({
      name: 'Agus Setiawan',
      scheduled: false,
    })
  })

  it('login + nama belum dimuat: pakai id', () => {
    expect(liveOperator({ loggedIn: true, operatorId: 'OPR-1001' })).toEqual({
      name: 'OPR-1001',
      scheduled: false,
    })
  })

  it('tidak login + roster: terjadwal', () => {
    expect(liveOperator({ loggedIn: false, operatorId: null, names, rosterName: 'Irfan Maulana' })).toEqual({
      name: 'Irfan Maulana',
      scheduled: true,
    })
  })

  it('semua kosong', () => {
    expect(liveOperator({})).toEqual({ name: null, scheduled: true })
  })
})
