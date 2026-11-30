/**
 * Logika murni impor histori asli (profil wbn, docs/superpowers/plans/2026-12-01-nickel-wbn-seed.md Fase 5):
 * alasan standby ke delay_code, teks breakdown ke kategori, susunan status dalam satu shift dari jam HM,
 * dan penyebaran ritase dalam jam operasi. Tanpa IO, dites di import-map.test.ts.
 */

export const MIN = 60_000
export const H = 3_600_000
export const SHIFT_MS = 12 * H

/**
 * Alasan standby di sheet HM -> delay_code terdekat (data/master/delay-codes.json).
 * Kosong (null) = standby rutin: ganti shift (S04), ISHOMA (S03), sisanya menunggu perintah (S06).
 */
export const STANDBY_REASON_CODE: Readonly<Record<string, string>> = {
  'TIDAK ADA PEKERJAAN': 'S06', // Menunggu perintah
  STANDBY: 'S06',
  'UNIT SPARE': 'S06', // unit cadangan, belum dipakai
  WORKSHOP: 'S14', // Standby due to Ready: unit di workshop, sudah siap tapi belum kerja
  'COMPLETED COMPONENT': 'S14', // komponen selesai dipasang, siap kerja
}

export function standbyCode(reason: string | null): string | null {
  if (!reason?.trim()) return null
  return STANDBY_REASON_CODE[reason.trim().toUpperCase()] ?? 'S06'
}

/** Kata kunci kategori breakdown (data/master/breakdown-categories.json); `PM` = servis terjadwal. */
const BD_KEYWORDS: readonly [string, RegExp][] = [
  ['PM', /\b(SCHEDULE|SCHEDULED|SERVICE|PS ?\d+|PM ?\d+|PERIODIC|WEEKLY)\b/],
  ['B01', /\b(TYRE|TYRES|TIRE|BAN|BOCOR|VELG)\b/],
  ['B07', /\b(TRACK\w*|UNDERCARRIAGE|ROLLER|IDLER|SPROCKET|SHOE|ADJUSTER)\b/],
  ['B06', /\b(BRAKE|BRAKES|BREAK|REM)\b/], // BREAK: salah ketik umum (PARKING BREAK)
  [
    'B05',
    /\b(TRANSMI\w*|DROP ?BOX|DROBBOX|PROPELLER|DIFF\w*|FINAL DRIVE|AXLE|GEAR\w*|KOPLING|CLUTCH|COUPLING|PTO)\b/,
  ],
  ['B03', /\b(HYD\w*|HOSE|CYL\w*|PUMP|VALVE|SEAL|ACCUMULATOR|DUMP BODY|HOIST)\b/],
  [
    'B04',
    /\b(ELECTRIC\w*|LISTRIK|WIRING|HARNES\w*|SENSOR|\w*LAMP\w*|BATTERY|BATERAI|ALTERNATOR|STARTER|STARTING|SWITCH|CONTROLLER|FUSE|RELAY|ECM|TCS|ERROR)\b/,
  ],
  [
    'B02',
    /\b(ENGINE|E\/G|MESIN|RADIATOR|COOLANT|THERMOSTAT|TURBO\w*|INJECTOR|OVERHEAT|BELT|EXHAUST|PRIMING|FAN|LOW POWER|CANT START|CANT RUNNING|RPM|FUEL|FILTER)\b/,
  ],
]
const ACCIDENT = /\b(ACCIDENT|KECELAKAAN|INSIDEN|INCIDENT|TABRAK\w*|TERBALIK|ROLL ?OVER)\b/

export type BreakdownClass = { kind: 'maintenance' } | { kind: 'breakdown'; category: string }

/**
 * Teks Justifikasi Breakdown -> kategori. Baris bertanda `(DONE)` sudah selesai, jadi yang dinilai baris yang
 * masih terbuka (kalau ada). Kecelakaan selalu menang; selain itu kata kunci yang paling awal di teks.
 * Servis terjadwal (SCHEDULE PS 250 H) = maintenance (M01), bukan breakdown. Tidak cocok apa pun = B09.
 */
export function classifyBreakdown(text: string | null): BreakdownClass {
  const all = (text ?? '').toUpperCase()
  const open = all
    .split('\n')
    .filter((l) => l.trim() && !l.includes('(DONE)'))
    .join('\n')
  const t = open || all
  if (ACCIDENT.test(t)) return { kind: 'breakdown', category: 'B08' }
  let best: { code: string; at: number } | null = null
  for (const [code, re] of BD_KEYWORDS) {
    const m = re.exec(t)
    if (m && (!best || m.index < best.at)) best = { code, at: m.index }
  }
  if (!best) return { kind: 'breakdown', category: 'B09' }
  return best.code === 'PM' ? { kind: 'maintenance' } : { kind: 'breakdown', category: best.code }
}

export type Seg = {
  status: 'operating' | 'standby' | 'breakdown' | 'maintenance'
  reason: string | null
  start: number
  end: number
}

/**
 * Susunan status satu shift dari jam HM (tidak ada jam mulai di data, jadi urutannya dikarang):
 * ganti shift (S04, maks 30 menit) dulu, operasi, standby dipecah mengapit ISHOMA (S03 maks 60 menit kalau
 * alasan kosong), operasi lagi. Breakdown satu blok: di awal shift (lanjutan shift sebelumnya), di akhir
 * (berlanjut ke shift berikutnya), atau di tengah jam operasi pertama (`midFrac`). Total di atas 12 jam
 * diskalakan; kurang dari 12 jam menyisakan celah di akhir (tidak tercatat).
 */
export function layoutShift(p: {
  start: number
  whH: number
  bdH: number
  sbH: number
  standbyCode: string | null
  bdAt: 'start' | 'mid' | 'end'
  /** ms dari awal shift ke mulai ISHOMA, null kalau tidak ada */
  ishomaOffsetMs: number | null
  midFrac: number
}): Seg[] {
  let W = Math.max(0, p.whH) * H
  let B = Math.max(0, p.bdH) * H
  let S = Math.max(0, p.sbH) * H
  const total = W + B + S
  if (total > SHIFT_MS) {
    const k = SHIFT_MS / total
    W *= k
    B *= k
    S *= k
  }
  const handover = Math.min(S, 30 * MIN)
  S -= handover
  const ish = p.standbyCode === null && p.ishomaOffsetMs !== null ? Math.min(S, 60 * MIN) : 0
  const rest = S - ish
  const restCode = p.standbyCode ?? 'S06'
  const restBefore = rest / 2
  const lead = p.bdAt === 'start' ? B : 0
  const op1 =
    p.ishomaOffsetMs === null ? W : Math.min(W, Math.max(0, p.ishomaOffsetMs - lead - handover - restBefore))
  type Part = { status: Seg['status']; reason: string | null; ms: number }
  const parts: Part[] = [
    { status: 'standby', reason: 'S04', ms: handover },
    { status: 'operating', reason: null, ms: op1 },
    { status: 'standby', reason: restCode, ms: restBefore },
    { status: 'standby', reason: 'S03', ms: ish },
    { status: 'standby', reason: restCode, ms: rest - restBefore },
    { status: 'operating', reason: null, ms: W - op1 },
  ]
  const bd: Part = { status: 'breakdown', reason: null, ms: B }
  if (p.bdAt === 'start') parts.unshift(bd)
  else if (p.bdAt === 'end') parts.push(bd)
  else {
    // tengah: potong blok operasi pertama yang ada isinya
    const i = parts.findIndex((x) => x.status === 'operating' && x.ms > 0)
    if (i < 0) parts.push(bd)
    else {
      const a = (parts[i] as Part).ms * Math.min(0.9, Math.max(0.1, p.midFrac))
      parts.splice(i, 1, { ...(parts[i] as Part), ms: a }, bd, {
        ...(parts[i] as Part),
        ms: (parts[i] as Part).ms - a,
      })
    }
  }
  const out: Seg[] = []
  let t = p.start
  for (const x of parts) {
    if (x.ms < 1000) continue
    const end = t + x.ms
    const last = out.at(-1)
    if (last && last.status === x.status && last.reason === x.reason) last.end = end
    else out.push({ status: x.status, reason: x.reason, start: t, end })
    t = end
  }
  // pembulatan ke detik supaya batas antar interval pas (unique unit_id, started_at)
  for (const s of out) {
    s.start = Math.round(s.start / 1000) * 1000
    s.end = Math.round(s.end / 1000) * 1000
  }
  return out.filter((s) => s.end > s.start)
}

/**
 * Bagi `n` ritase ke blok operasi sebanding panjangnya (sisa pembagian ke blok dengan pecahan terbesar),
 * lalu tiap blok dibagi rata. Hasil urut waktu, tidak ada slot yang melewati jeda.
 */
export function spreadTrips(blocks: readonly [number, number][], n: number): [number, number][] {
  const total = blocks.reduce((a, [s, e]) => a + Math.max(0, e - s), 0)
  if (n <= 0 || total <= 0) return []
  const raw = blocks.map(([s, e]) => (n * Math.max(0, e - s)) / total)
  const count = raw.map(Math.floor)
  let left = n - count.reduce((a, b) => a + b, 0)
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1])
  for (const [, i] of order) {
    if (left <= 0) break
    count[i] = (count[i] ?? 0) + 1
    left--
  }
  const out: [number, number][] = []
  blocks.forEach(([s, e], i) => {
    const k = count[i] ?? 0
    const step = (e - s) / k
    for (let j = 0; j < k; j++) out.push([s + j * step, s + (j + 1) * step])
  })
  return out
}

export type Phases = {
  queueLoad: number
  load: number
  haul: number
  queueDump: number
  dump: number
  ret: number
}

/**
 * Fase satu ritase (ms) yang totalnya = panjang slot (maks `maxMs`). Nominal dari kalibrasi fleet dikali
 * `jitter`; sisa waktu jadi antri muat 40%, angkut 20%, kembali 20%, antri buang 20%; slot lebih pendek
 * dari nominal = semua fase diskalakan, tanpa antri.
 */
export function cyclePhases(
  slotMs: number,
  nominal: { load: number; haul: number; dump: number; ret: number },
  maxMs: number,
  jitter: () => number,
): Phases {
  const total = Math.min(slotMs, maxMs)
  const b = {
    load: nominal.load * jitter(),
    haul: nominal.haul * jitter(),
    dump: nominal.dump * jitter(),
    ret: nominal.ret * jitter(),
  }
  const sum = b.load + b.haul + b.dump + b.ret
  if (sum >= total) {
    const k = total / sum
    return {
      queueLoad: 0,
      load: b.load * k,
      haul: b.haul * k,
      queueDump: 0,
      dump: b.dump * k,
      ret: b.ret * k,
    }
  }
  const x = total - sum
  return {
    queueLoad: x * 0.4,
    load: b.load,
    haul: b.haul + x * 0.2,
    queueDump: x * 0.2,
    dump: b.dump,
    ret: b.ret + x * 0.2,
  }
}

/** Bagi `total` ke `n` bagian 2 desimal yang jumlahnya tepat `total` dibulatkan 2 desimal. */
export function splitPayload(total: number, n: number): number[] {
  if (n <= 0) return []
  const cents = Math.round(total * 100)
  const base = Math.floor(cents / n)
  const rem = cents - base * n
  return Array.from({ length: n }, (_, i) => (base + (i < rem ? 1 : 0)) / 100)
}

/** Sumber isi BBM dari lokasi: tempat tetap (fuel station, workshop, mess) = FS, selain itu fuel truck (FT). */
export function refuelSource(location: string | null): 'FS' | 'FT' {
  return /^(FUEL STATION|WS|PLATFORM|MESS|MES |BELAKANG WS|PITSTOP)/.test((location ?? '').toUpperCase())
    ? 'FS'
    : 'FT'
}
