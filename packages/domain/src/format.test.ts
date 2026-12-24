import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  fmtClock,
  fmtDate,
  fmtDistance,
  fmtDuration,
  fmtHmInput,
  fmtKm,
  fmtList,
  fmtMinutes,
  fmtNumber,
  fmtPct,
  fmtQty,
  fmtRatio,
  fmtSpeed,
  fmtTime,
  fmtTimeSec,
  fmtWeekday,
  fmtWeekdayDate,
  formatSta,
  parseHm,
  DEFAULT_SITE_TZ as SITE_TZ,
  setLocaleResolver,
  setSiteTimeZone,
  setSiteTimeZoneResolver,
  siteTimeZone,
  staOffsets,
  tzLabel,
} from './format'

describe('STA', () => {
  it('formatSta km+mmm, dibulatkan ke meter, minimal 0', () => {
    expect(formatSta(0)).toBe('STA 0+000')
    expect(formatSta(50)).toBe('STA 0+050')
    expect(formatSta(1250)).toBe('STA 1+250')
    expect(formatSta(1249.6)).toBe('STA 1+250')
    expect(formatSta(-3)).toBe('STA 0+000')
  })

  it('staOffsets tiap 50 m termasuk ujung kalau pas', () => {
    expect(staOffsets(120)).toEqual([0, 50, 100])
    expect(staOffsets(100)).toEqual([0, 50, 100])
    expect(staOffsets(0)).toEqual([0])
  })
})

describe('format id-ID', () => {
  it('ribuan titik, desimal koma', () => {
    expect(fmtNumber(12500)).toBe('12.500')
    expect(fmtQty(12500, 'BCM')).toBe('12.500 BCM')
    expect(fmtRatio(0.78, 'L/BCM')).toBe('0,78 L/BCM')
    expect(fmtNumber(null)).toBe('-')
  })

  it('persen', () => {
    expect(fmtPct(0.92)).toBe('92%')
    expect(fmtPct(0.916, 1)).toBe('91,6%')
  })

  it('KM, speed, jarak, menit', () => {
    expect(fmtKm(5)).toBe('KM 5,0')
    expect(fmtKm(5.24)).toBe('KM 5,2')
    expect(fmtSpeed(31.6)).toBe('32 km/jam')
    expect(fmtDistance(604)).toBe('600 m')
    expect(fmtDistance(1240)).toBe('1,2 km')
    expect(fmtMinutes(6.5)).toBe('6,5 mnt')
  })

  it('durasi', () => {
    expect(fmtDuration(45)).toBe('45 dtk')
    expect(fmtDuration(390)).toBe('6 mnt 30 dtk')
    expect(fmtDuration(600)).toBe('10 mnt')
    expect(fmtDuration(7500)).toBe('2 j 05 mnt')
  })

  it('jam & tanggal dalam WITA', () => {
    const d = new Date('2026-11-05T02:42:00Z') // 10.42 WITA
    expect(fmtTime(d)).toBe('10.42')
    expect(fmtDate(d)).toBe('5 Nov 2026')
  })

  describe('zona waktu site (satu waktu, tanpa konversi)', () => {
    afterEach(() => setSiteTimeZone(SITE_TZ))
    const d = new Date('2026-11-05T16:30:00Z') // 6 Nov 00.30 WITA

    it.each([
      ['Asia/Jakarta', 'WIB', '23.30', '5 Nov 2026', 'Kamis'],
      ['Asia/Makassar', 'WITA', '00.30', '6 Nov 2026', 'Jumat'],
      ['Asia/Jayapura', 'WIT', '01.30', '6 Nov 2026', 'Jumat'],
    ])('%s: jam, tanggal, hari, label ikut zona site', (tz, label, time, date, day) => {
      setSiteTimeZone(tz)
      expect(siteTimeZone()).toBe(tz)
      expect(tzLabel()).toBe(label)
      expect(fmtTime(d)).toBe(time)
      expect(fmtTimeSec(d)).toBe(`${time}.00`)
      expect(fmtDate(d)).toBe(date)
      expect(fmtWeekday(d)).toBe(day)
    })
  })

  it('HM ketikan: desimal koma, maksimal 1 angka di belakang koma', () => {
    expect(parseHm('12345,6')).toBe(12345.6)
    expect(parseHm(' 8 ')).toBe(8)
    expect(parseHm('12345.6')).toBeNull()
    expect(parseHm('12.345,6')).toBeNull()
    expect(parseHm('12345,67')).toBeNull()
    expect(parseHm('12345,')).toBeNull()
    expect(parseHm('-5')).toBeNull()
    expect(parseHm('')).toBeNull()
    expect(fmtHmInput(15780.2)).toBe('15780,2')
    expect(fmtHmInput(100)).toBe('100,0')
  })

  it('tidak pernah menghasilkan em dash atau en dash', () => {
    const all = [fmtNumber(undefined), fmtQty(null, 'BCM'), fmtPct(Number.NaN), fmtKm(null)].join('')
    expect(all).not.toMatch(/[–—]/)
  })
})

describe('format mode Inggris', () => {
  afterEach(() => setLocaleResolver(() => 'id'))

  it('angka, satuan, jam, dan tanggal ikut bahasa aktif', () => {
    setLocaleResolver(() => 'en')
    expect(fmtQty(12500, 'BCM')).toBe('12,500 BCM')
    expect(fmtRatio(0.78, 'L/BCM')).toBe('0.78 L/BCM')
    expect(fmtKm(5)).toBe('KM 5.0')
    expect(fmtSpeed(32)).toBe('32 km/h')
    expect(fmtMinutes(6.5)).toBe('6.5 min')
    expect(fmtDuration(390)).toBe('6 min 30 sec')
    expect(fmtTime('2026-11-05T02:42:00Z')).toBe('10:42')
    expect(fmtDate('2026-11-05T02:42:00Z')).toBe('5 Nov 2026')
  })

  it('daftar ikut bahasa aktif', () => {
    setLocaleResolver(() => 'en')
    expect(fmtList(['Fuel', 'Cameras', 'Playback'])).toBe('Fuel, Cameras, and Playback')
  })
})

describe('hari, jam shift', () => {
  afterEach(() => setLocaleResolver(() => 'id'))

  it('id', () => {
    expect(fmtWeekdayDate('2026-11-07T02:00:00Z')).toBe('Sabtu 7 Nov')
    expect(fmtWeekday('2026-11-07T23:00:00Z')).toBe('Minggu')
    expect(fmtClock('07:30')).toBe('07.30')
  })

  it('en', () => {
    setLocaleResolver(() => 'en')
    expect(fmtWeekdayDate('2026-11-07T02:00:00Z')).toBe('Saturday 7 Nov')
    expect(fmtWeekday('2026-11-07T23:00:00Z')).toBe('Sunday')
    expect(fmtClock('07:30')).toBe('07:30')
  })
})

describe('fmtList', () => {
  it('gabung daftar dengan dan', () => {
    expect(fmtList(['BBM'])).toBe('BBM')
    expect(fmtList(['BBM', 'Kamera'])).toBe('BBM dan Kamera')
    expect(fmtList(['BBM', 'Kamera', 'Playback'])).toBe('BBM, Kamera, dan Playback')
  })
})

describe('resolver zona waktu', () => {
  afterEach(() => setSiteTimeZoneResolver(null))

  it('resolver zona waktu menang atas setSiteTimeZone, null mengembalikan', () => {
    setSiteTimeZone('Asia/Makassar')
    setSiteTimeZoneResolver(() => 'Asia/Jayapura')
    expect(fmtTime('2026-12-23T00:00:00Z')).toBe('09.00')
    setSiteTimeZoneResolver(null)
    expect(fmtTime('2026-12-23T00:00:00Z')).toBe('08.00')
  })

  it('salinan modul lain (komponen klien saat SSR) tidak kena resolver, tetap memakai setSiteTimeZone', async () => {
    setSiteTimeZone('Asia/Makassar')
    setSiteTimeZoneResolver(() => {
      throw new Error('konteks site kosong')
    })
    vi.resetModules()
    const ssr = await import('./format')
    expect(ssr.siteTimeZone()).toBe('Asia/Makassar')
  })
})
