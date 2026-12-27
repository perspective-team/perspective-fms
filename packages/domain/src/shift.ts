/**
 * Shift & waktu site (zona profil aktif: bka WITA, wbn WIT, lihat `siteTimeZone()`). Simpan UTC.
 * "Jam lokal" dan "tanggal" di bawah = jam/tanggal di zona site.
 * Shift malam punya shift_date = tanggal saat shift dimulai. Lihat docs/03-domain-mining.md bagian 2.
 *
 * Jadwal shift berversi (docs/superpowers/specs/2026-11-07-jam-shift-design.md): daftar versi urut
 * `effectiveFrom`. Perpindahan versi lewat satu shift transisi `[transitionStart, effectiveFrom)` yang
 * kodenya = kode shift versi lama yang mulai di `transitionStart`. DS berakhir saat NS mulai dan
 * sebaliknya, jadi tidak ada celah atau tumpang tindih.
 */
import { TZDate } from '@date-fns/tz'
import type { ShiftCode, ShiftScheduleVersionWire, ShiftScheduleWire } from '@fms/shared'
import { siteTimeZone } from './format'

export type ShiftInfo = {
  code: ShiftCode
  name: string
  /** tanggal shift (YYYY-MM-DD, kalender site saat shift mulai) */
  shiftDate: string
  start: Date
  end: Date
}

export type ShiftScheduleVersion = {
  /** mulai berlaku (batas pertama jadwal ini); versi awal = `SCHEDULE_ORIGIN` */
  effectiveFrom: Date
  /** mulai shift transisi (jam lama); versi awal = null */
  transitionStart: Date | null
  /** jam site `HH:MM` */
  dsStart: string
  nsStart: string
  dsIshomaStart: string
  nsIshomaStart: string
}

/** Urut `effectiveFrom` naik; elemen pertama `effectiveFrom = SCHEDULE_ORIGIN`, `transitionStart = null`. */
export type ShiftSchedule = readonly ShiftScheduleVersion[]

/** Awal waktu (Date terkecil). Di DB `'-infinity'`, di wire `null`. */
export const SCHEDULE_ORIGIN = new Date(-8.64e15)

export const INITIAL_SCHEDULE: ShiftSchedule = Object.freeze([
  Object.freeze({
    effectiveFrom: SCHEDULE_ORIGIN,
    transitionStart: null,
    dsStart: '06:00',
    nsStart: '18:00',
    dsIshomaStart: '11:30',
    nsIshomaStart: '23:30',
  }),
]) as ShiftSchedule

export const SHIFT_NAMES: Record<ShiftCode, string> = { DS: 'Shift Siang', NS: 'Shift Malam' }

// ---------------------------------------------------------------- penahan jadwal per proses

type ScheduleHolder = typeof globalThis & { __fmsShiftSchedule?: ShiftSchedule }

// Bukan globalThis, alasannya sama dengan `resolveSiteTz` di format.ts
let resolveSchedule: (() => ShiftSchedule) | null = null

/**
 * Pasang jadwal aktif proses ini (worker dan simulator saat berubah, browser dari API). Server web memakai resolver.
 * Disimpan di `globalThis` karena Next bisa memuat modul lebih dari sekali.
 */
export function setShiftSchedule(s: ShiftSchedule): void {
  ;(globalThis as ScheduleHolder).__fmsShiftSchedule = s
}

export function currentShiftSchedule(): ShiftSchedule {
  return resolveSchedule?.() ?? (globalThis as ScheduleHolder).__fmsShiftSchedule ?? INITIAL_SCHEDULE
}

/** Jadwal per request (web multi site). null = balik ke `setShiftSchedule`. */
export function setShiftScheduleResolver(r: (() => ShiftSchedule) | null): void {
  resolveSchedule = r
}

// ---------------------------------------------------------------- helper waktu

function parseHm(hm: string): [number, number] {
  const [h, m] = hm.split(':').map(Number)
  return [h ?? 0, m ?? 0]
}

function ymd(d: TZDate): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** Instan untuk tanggal site `date` (YYYY-MM-DD) jam `hhmm`, `dayOffset` hari setelahnya. */
function atLocal(date: string, hhmm: string, dayOffset = 0): Date {
  const [y, mo, d] = date.split('-').map(Number)
  const [h, m] = parseHm(hhmm)
  return new Date(
    new TZDate(y ?? 1970, (mo ?? 1) - 1, (d ?? 1) + dayOffset, h, m, 0, siteTimeZone()).getTime(),
  )
}

/** 00:00 tanggal site `date` (YYYY-MM-DD) sebagai Date UTC. */
export function startOfSiteDate(date: string): Date {
  return atLocal(date, '00:00')
}

/** `YYYY-MM-DD` + `days` hari kalender. */
export function plusDays(date: string, days: number): string {
  const [y, mo, d] = date.split('-').map(Number)
  const t = new Date(Date.UTC(y ?? 1970, (mo ?? 1) - 1, (d ?? 1) + days))
  return t.toISOString().slice(0, 10)
}

/** Menit sejak 00:00 waktu site (0..1439). */
export function siteMinuteOfDay(at: Date): number {
  const l = new TZDate(at.getTime(), siteTimeZone())
  return l.getHours() * 60 + l.getMinutes()
}

/** Tanggal kalender site (YYYY-MM-DD) untuk sebuah instan. */
export function siteDate(at: Date, tz: string = siteTimeZone()): string {
  return ymd(new TZDate(at.getTime(), tz))
}

/** Awal hari kalender site (00:00) sebagai Date UTC. */
export function startOfSiteDay(at: Date, tz: string = siteTimeZone()): Date {
  const l = new TZDate(at.getTime(), tz)
  return new Date(new TZDate(l.getFullYear(), l.getMonth(), l.getDate(), 0, 0, 0, tz).getTime())
}

function startOf(v: ShiftScheduleVersion, code: ShiftCode): string {
  return code === 'DS' ? v.dsStart : v.nsStart
}

function info(code: ShiftCode, start: Date, end: Date): ShiftInfo {
  return {
    code,
    name: SHIFT_NAMES[code],
    shiftDate: siteDate(start),
    start: new Date(start.getTime()),
    end: new Date(end.getTime()),
  }
}

/** Indeks versi terakhir dengan `effectiveFrom <= at`. */
function versionIndexAt(schedule: ShiftSchedule, at: Date): number {
  let i = 0
  for (let k = 1; k < schedule.length; k++) {
    if ((schedule[k] as ShiftScheduleVersion).effectiveFrom.getTime() <= at.getTime()) i = k
    else break
  }
  return i
}

/** Shift biasa satu versi (tanpa melihat versi lain). */
function regularShiftAt(v: ShiftScheduleVersion, at: Date): ShiftInfo {
  const today = siteDate(at)
  let best: { code: ShiftCode; date: string; start: Date } | null = null
  for (const code of ['DS', 'NS'] as const) {
    for (const off of [0, -1]) {
      const date = plusDays(today, off)
      const start = atLocal(date, startOf(v, code))
      if (start.getTime() <= at.getTime() && (!best || start.getTime() > best.start.getTime())) {
        best = { code, date, start }
      }
    }
  }
  if (!best) throw new Error('Definisi shift tidak lengkap')
  const end = best.code === 'DS' ? atLocal(best.date, v.nsStart) : atLocal(best.date, v.dsStart, 1)
  return info(best.code, best.start, end)
}

// ---------------------------------------------------------------- jadwal berversi

type ShiftCacheEntry = { tz: string; lo: number; hi: number; info: ShiftInfo }
/**
 * Hasil `shiftAtIn` terakhir per jadwal: worker memanggilnya tiap sampel telemetri dan simulator tiap tick, dan
 * TZDate mahal (dulu 65% CPU worker saat mengejar data). Berlaku selama `at` di [lo, hi) dan zona site sama.
 */
const shiftCache = new WeakMap<ShiftSchedule, ShiftCacheEntry[]>()

const copyInfo = (s: ShiftInfo): ShiftInfo => ({
  ...s,
  start: new Date(s.start.getTime()),
  end: new Date(s.end.getTime()),
})

/** Shift yang berjalan pada instan `at` menurut `schedule`. */
export function shiftAtIn(schedule: ShiftSchedule, at: Date): ShiftInfo {
  const ms = at.getTime()
  const tz = siteTimeZone()
  const cached = shiftCache.get(schedule)
  const hit = cached?.find((c) => c.tz === tz && ms >= c.lo && ms < c.hi)
  if (hit) return copyInfo(hit.info)
  const i = versionIndexAt(schedule, at)
  const v = schedule[i] as ShiftScheduleVersion
  const next = schedule[i + 1]
  let result: ShiftInfo
  let lo: number
  let hi: number
  if (next?.transitionStart && ms >= next.transitionStart.getTime()) {
    const t = next.transitionStart
    result = info(regularShiftAt(v, t).code, t, next.effectiveFrom)
    lo = t.getTime()
    hi = next.effectiveFrom.getTime()
  } else {
    result = regularShiftAt(v, at)
    // jangan melewati batas versi: awal versi ini, dan transisi/awal versi berikutnya
    lo = Math.max(result.start.getTime(), v.effectiveFrom.getTime())
    const nextAt = next ? (next.transitionStart ?? next.effectiveFrom).getTime() : Number.POSITIVE_INFINITY
    hi = Math.min(result.end.getTime(), nextAt)
  }
  const list = cached ?? []
  list.unshift({ tz, lo, hi, info: copyInfo(result) })
  if (list.length > 4) list.pop()
  if (!cached) shiftCache.set(schedule, list)
  return result
}

/** Shift berdasarkan tanggal + kode (mis. untuk laporan). */
export function shiftByDateIn(schedule: ShiftSchedule, shiftDate: string, code: ShiftCode): ShiftInfo {
  for (let k = schedule.length - 1; k >= 0; k--) {
    const s = atLocal(shiftDate, startOf(schedule[k] as ShiftScheduleVersion, code))
    const x = shiftAtIn(schedule, s)
    if (x.code === code && x.shiftDate === shiftDate && x.start.getTime() === s.getTime()) return x
  }
  throw new Error(`Shift ${code} ${shiftDate} tidak ada di jadwal`)
}

/** Shift sebelumnya dari shift yang diberikan. */
export function previousShiftIn(schedule: ShiftSchedule, s: ShiftInfo): ShiftInfo {
  return shiftAtIn(schedule, new Date(s.start.getTime() - 1))
}

/** Hari produksi = mulai DS sampai mulai DS berikutnya (23/24/25 jam). */
export function productionDayIn(schedule: ShiftSchedule, date: string): { start: Date; end: Date } {
  return { start: shiftByDateIn(schedule, date, 'DS').start, end: shiftByDateIn(schedule, date, 'NS').end }
}

/** Hari produksi yang beririsan `[from, to)`, urut. */
export function productionDaysBetween(
  schedule: ShiftSchedule,
  from: Date,
  to: Date,
): { date: string; start: Date; end: Date }[] {
  const out: { date: string; start: Date; end: Date }[] = []
  if (to.getTime() <= from.getTime()) return out
  let date = shiftAtIn(schedule, from).shiftDate
  for (;;) {
    const day = productionDayIn(schedule, date)
    if (day.start.getTime() >= to.getTime()) break
    if (day.end.getTime() > from.getTime()) out.push({ date, ...day })
    date = plusDays(date, 1)
  }
  return out
}

/** Shift yang beririsan `[from, to)`, urut. */
export function shiftsBetween(schedule: ShiftSchedule, from: Date, to: Date): ShiftInfo[] {
  const out: ShiftInfo[] = []
  if (to.getTime() <= from.getTime()) return out
  let x = shiftAtIn(schedule, from)
  while (x.start.getTime() < to.getTime()) {
    out.push(x)
    x = shiftAtIn(schedule, x.end)
  }
  return out
}

/**
 * `active` = versi yang berlaku di `now`; `inTransition` = versi berikutnya kalau shift transisinya
 * sedang berjalan; `scheduled` = versi terakhir kalau shift transisinya belum mulai.
 */
export function scheduleStatus(
  schedule: ShiftSchedule,
  now: Date,
): {
  active: ShiftScheduleVersion
  inTransition: ShiftScheduleVersion | null
  scheduled: ShiftScheduleVersion | null
} {
  const i = versionIndexAt(schedule, now)
  const next = schedule[i + 1]
  const last = schedule[schedule.length - 1] as ShiftScheduleVersion
  return {
    active: schedule[i] as ShiftScheduleVersion,
    inTransition: next?.transitionStart && next.transitionStart.getTime() <= now.getTime() ? next : null,
    scheduled: last.transitionStart && last.transitionStart.getTime() > now.getTime() ? last : null,
  }
}

/** Versi yang berlaku di `at` jadi versi awal + versi sesudahnya (buang histori yang tak dipakai lagi). */
export function trimSchedule(schedule: ShiftSchedule, at: Date): ShiftSchedule {
  const i = versionIndexAt(schedule, at)
  const v = schedule[i] as ShiftScheduleVersion
  return [{ ...v, effectiveFrom: SCHEDULE_ORIGIN, transitionStart: null }, ...schedule.slice(i + 1)]
}

/**
 * Jendela ISHOMA shift ini (lebar `windowMin` menit, dipotong di akhir shift). Shift transisi memakai
 * jam ISHOMA versi lama. null kalau ISHOMA mulai di/sesudah akhir shift.
 */
export function ishomaWindowFor(
  schedule: ShiftSchedule,
  shift: ShiftInfo,
  windowMin: number,
): { start: Date; end: Date } | null {
  const v = schedule[versionIndexAt(schedule, shift.start)] as ShiftScheduleVersion
  const hhmm = shift.code === 'DS' ? v.dsIshomaStart : v.nsIshomaStart
  let start = atLocal(shift.shiftDate, hhmm)
  if (start.getTime() < shift.start.getTime()) start = atLocal(shift.shiftDate, hhmm, 1)
  if (start.getTime() >= shift.end.getTime()) return null
  const end = Math.min(start.getTime() + windowMin * 60_000, shift.end.getTime())
  return { start, end: new Date(end) }
}

// ---------------------------------------------------------------- wire

export function versionFromWire(v: ShiftScheduleVersionWire): ShiftScheduleVersion {
  return {
    effectiveFrom: v.effectiveFrom ? new Date(v.effectiveFrom) : SCHEDULE_ORIGIN,
    transitionStart: v.transitionStart ? new Date(v.transitionStart) : null,
    dsStart: v.dsStart,
    nsStart: v.nsStart,
    dsIshomaStart: v.dsIshomaStart,
    nsIshomaStart: v.nsIshomaStart,
  }
}

export function versionToWire(v: ShiftScheduleVersion): ShiftScheduleVersionWire {
  const origin = v.effectiveFrom.getTime() === SCHEDULE_ORIGIN.getTime()
  return {
    effectiveFrom: origin ? null : v.effectiveFrom.toISOString(),
    transitionStart: origin || !v.transitionStart ? null : v.transitionStart.toISOString(),
    dsStart: v.dsStart,
    nsStart: v.nsStart,
    dsIshomaStart: v.dsIshomaStart,
    nsIshomaStart: v.nsIshomaStart,
  }
}

/** Dari wire (diurutkan); daftar kosong = versi awal. */
export function scheduleFromWire(w: readonly ShiftScheduleVersionWire[]): ShiftSchedule {
  if (w.length === 0) return INITIAL_SCHEDULE
  return w.map(versionFromWire).sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime())
}

export function scheduleToWire(s: ShiftSchedule): ShiftScheduleWire {
  return s.map(versionToWire)
}

// ---------------------------------------------------------------- API lama (jadwal aktif proses)

/** Shift yang sedang berjalan pada instan `at` (jadwal aktif proses). */
export function shiftAt(at: Date): ShiftInfo {
  return shiftAtIn(currentShiftSchedule(), at)
}

/** Shift berdasarkan tanggal + kode (jadwal aktif proses). */
export function shiftByDate(shiftDate: string, code: ShiftCode): ShiftInfo {
  return shiftByDateIn(currentShiftSchedule(), shiftDate, code)
}

/** Shift sebelumnya dari shift yang diberikan (jadwal aktif proses). */
export function previousShift(s: ShiftInfo): ShiftInfo {
  return previousShiftIn(currentShiftSchedule(), s)
}

/** Progres shift 0..1 pada instan `at`. */
export function shiftProgress(s: ShiftInfo, at: Date): number {
  const total = s.end.getTime() - s.start.getTime()
  return Math.min(1, Math.max(0, (at.getTime() - s.start.getTime()) / total))
}
