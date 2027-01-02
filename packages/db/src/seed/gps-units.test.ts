import { masterFiles } from '@fms/shared/master'
import { expect, it } from 'vitest'
import { parseGpsUnits } from './gps-units'

const models = masterFiles.equipmentModels()
const IMEI = '860000000000001'

it('SEED_GPS_UNITS: cuma unit site ini, model bawaan kendaraan ringan', () => {
  const value = `bka:b 1234 tes:${IMEI}, mbma:DTS 999:860000000000002, bka:DT-999:860000000000003:HD785-7`
  expect(parseGpsUnits(value, 'bka', models)).toEqual([
    { id: 'B 1234 TES', imei: IMEI, modelId: 'HILUX-DC', cls: 'light_vehicle' },
    { id: 'DT-999', imei: '860000000000003', modelId: 'HD785-7', cls: 'dump_truck' },
  ])
  for (const empty of [undefined, '', ' , ']) expect(parseGpsUnits(empty, 'bka', models)).toEqual([])
})

it('SEED_GPS_UNITS: salah tulis ditolak, juga untuk site lain', () => {
  for (const bad of [
    'B 1234 TES',
    `bka:B1234TES:${IMEI}`,
    'mbma:B 1234 TES:123',
    `bka:B 1234 TES:${IMEI}:TIDAK-ADA`,
  ])
    expect(() => parseGpsUnits(bad, 'bka', models), bad).toThrow(/SEED_GPS_UNITS/)
  // site tanpa model kendaraan ringan: model harus disebut
  const trucks = models.filter((m) => m.cls === 'dump_truck')
  expect(() => parseGpsUnits(`bka:B 1234 TES:${IMEI}`, 'bka', trucks)).toThrow(/HD785-7/)
})
