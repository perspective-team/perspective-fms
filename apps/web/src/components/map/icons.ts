'use client'

/**
 * Ikon alat tampak atas, digambar di canvas per status (warna dari token) dan didaftarkan ke MapLibre.
 * Ikon menghadap utara (atas), diputar sesuai heading oleh layer. Truk bermuatan: bak terisi; kosong: outline.
 */
import { type UnitClass, type UnitStatus, WAYPOINT_COLORS, type WaypointColor } from '@fms/shared'
import type { Map as MlMap } from 'maplibre-gl'
import type { ThemeColors } from '@/lib/theme-colors'
import { SPRITE_SVGS } from './truck-sprites'

export const ICON_KINDS = [
  'dump_truck_large',
  'dump_truck_mid',
  'dump_truck_onroad',
  'excavator',
  'dozer',
  'grader',
  'water_truck',
  'fuel_truck',
  'light_vehicle',
] as const
export type IconKind = (typeof ICON_KINDS)[number]

/**
 * Ikon cadangan per kelas, dipakai kalau `equipment_model.icon` bukan IconKind yang dikenal.
 * shortcut: kelas nikel memakai glyph yang ada (belum ada ikon tower light/genset sendiri), ganti saat ada asetnya.
 */
export const CLASS_ICON: Record<UnitClass, IconKind> = {
  dump_truck: 'dump_truck_mid',
  excavator: 'excavator',
  dozer: 'dozer',
  grader: 'grader',
  water_truck: 'water_truck',
  fuel_truck: 'fuel_truck',
  light_vehicle: 'light_vehicle',
  adt: 'dump_truck_mid',
  wheel_loader: 'dozer',
  compactor: 'grader',
  tower_light: 'light_vehicle',
  genset: 'light_vehicle',
  manhaul: 'light_vehicle',
  support: 'light_vehicle',
}

/** Ikon peta unit: ikon model kalau dikenal, kalau tidak ikon kelasnya. */
export function unitIconKind(icon: string | null | undefined, cls: string): IconKind {
  if ((ICON_KINDS as readonly string[]).includes(icon ?? '')) return icon as IconKind
  return CLASS_ICON[cls as UnitClass] ?? 'light_vehicle'
}

const STATUSES: UnitStatus[] = ['operating', 'delay', 'standby', 'breakdown', 'maintenance', 'offline']
const SIZE = 48 // px logis
/**
 * Ikon unit digambar 1,5x (bukan 2x): ukuran tampil maks ~43 px, jadi tetap tajam di Retina, tapi atlas ikon
 * yang dibuat & diunggah ulang MapLibre tiap posisi unit berubah jadi ~44% lebih kecil.
 */
const ICON_SCALE = 1.5

type Draw = (c: CanvasRenderingContext2D, loaded: boolean, fill: string, ink: string) => void

function rr(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath()
  c.roundRect(x, y, w, h, r)
}

/**
 * Bodi kendaraan mengkilap tampak atas: wajah warna status + gradien gloss
 * memanjang (terang di depan, gelap di belakang) + satu garis kilau spekular.
 * Cahaya relatif ke bentuk (overlay rgba, bukan hitung warna) jadi tetap wajar
 * saat ikon diputar mengikuti heading dan bebas format warna token.
 */
function body(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
  ink: string,
) {
  rr(c, x, y, w, h, r)
  c.fillStyle = fill
  c.fill() // dasar (ikut halo dari makeIcon)
  const sb = c.shadowBlur
  c.shadowBlur = 0
  c.save()
  rr(c, x, y, w, h, r)
  c.clip()
  const g = c.createLinearGradient(x, y, x, y + h)
  g.addColorStop(0, 'rgba(255,255,255,0.42)')
  g.addColorStop(0.16, 'rgba(255,255,255,0.1)')
  g.addColorStop(0.52, 'rgba(0,0,0,0.02)')
  g.addColorStop(0.84, 'rgba(0,0,0,0.2)')
  g.addColorStop(1, 'rgba(0,0,0,0.32)')
  c.fillStyle = g
  c.fillRect(x, y, w, h)
  c.fillStyle = 'rgba(255,255,255,0.32)' // garis kilau spekular dekat tepi kiri
  rr(c, x + w * 0.14, y + h * 0.08, Math.max(1.2, w * 0.12), h * 0.84, Math.max(0.6, r * 0.5))
  c.fill()
  c.restore()
  c.shadowBlur = sb
  rr(c, x, y, w, h, r)
  c.strokeStyle = ink
  c.lineWidth = 1.3
  c.stroke()
}

/** Roda rantai/track gelap bertread (dark element, pakai token ink). */
function track(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, ink: string) {
  const sb = c.shadowBlur
  c.shadowBlur = 0
  rr(c, x, y, w, h, 1.5)
  c.fillStyle = ink
  c.fill()
  c.strokeStyle = 'rgba(255,255,255,0.16)' // garis tread melintang
  c.lineWidth = 0.9
  const n = Math.max(3, Math.round(h / 3))
  for (let i = 1; i < n; i++) {
    const ty = y + (h * i) / n
    c.beginPath()
    c.moveTo(x + 0.5, ty)
    c.lineTo(x + w - 0.5, ty)
    c.stroke()
  }
  c.shadowBlur = sb
}

/** Kaca kabin gelap dengan sedikit kilau. */
function glass(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const sb = c.shadowBlur
  c.shadowBlur = 0
  rr(c, x, y, w, h, r)
  c.fillStyle = 'rgba(16,18,24,0.82)'
  c.fill()
  rr(c, x + w * 0.1, y + h * 0.12, w * 0.46, h * 0.34, r * 0.6)
  c.fillStyle = 'rgba(255,255,255,0.16)'
  c.fill()
  c.shadowBlur = sb
}

/** Gundukan muatan sebagai piramida 4 sisi ber-facet (apex di tengah). */
function loadHeap(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  ink: string,
) {
  const sb = c.shadowBlur
  c.shadowBlur = 0
  const cx = x + w / 2
  const cy = y + h / 2
  const corners: [number, number][] = [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ]
  // tiap sisi -> segitiga ke apex tengah, shade beda (lowpoly)
  const faces: [number, number, number, number, string][] = [
    [x, y, x + w, y, 'rgba(255,255,255,0.32)'],
    [x + w, y, x + w, y + h, 'rgba(0,0,0,0.12)'],
    [x + w, y + h, x, y + h, 'rgba(0,0,0,0.34)'],
    [x, y + h, x, y, 'rgba(0,0,0,0.12)'],
  ]
  // dasar gundukan
  c.beginPath()
  c.moveTo(x, y + h)
  c.lineTo(x, y)
  c.lineTo(x + w, y)
  c.lineTo(x + w, y + h)
  c.closePath()
  c.fillStyle = fill
  c.fill()
  for (const [ax, ay, bx, by2, shade] of faces) {
    c.beginPath()
    c.moveTo(ax, ay)
    c.lineTo(bx, by2)
    c.lineTo(cx, cy)
    c.closePath()
    c.fillStyle = shade
    c.fill()
  }
  c.strokeStyle = ink
  c.globalAlpha = 0.45
  c.lineWidth = 1
  for (const [px, py] of corners) {
    c.beginPath()
    c.moveTo(cx, cy)
    c.lineTo(px, py)
    c.stroke()
  }
  c.globalAlpha = 1
  c.lineWidth = 1.5
  c.shadowBlur = sb
}

/** Truk tampak atas: kabin di depan (atas), bak di belakang, ban di sisi. */
function truck(len: number, wid: number, cabRatio: number, side = true): Draw {
  return (c, loaded, fill, ink) => {
    const x0 = (SIZE - wid) / 2
    const y0 = (SIZE - len) / 2
    const cab = len * cabRatio
    const by = y0 + cab + 1.5
    const bh = len - cab - 1.5
    // ban/roda di kedua sisi bak (digambar dulu, bodi menimpa tepi dalamnya)
    const ww = Math.max(2.6, wid * 0.17)
    track(c, x0 - ww * 0.55, by + 1, ww, bh - 2, ink)
    track(c, x0 + wid - ww * 0.45, by + 1, ww, bh - 2, ink)
    // kabin + kaca
    const cw = side ? wid * 0.92 : wid * 0.84
    const cxl = x0 + (wid - cw) / 2
    body(c, cxl, y0, cw, cab, 2.5, fill, ink)
    glass(c, cxl + cw * 0.16, y0 + cab * 0.24, cw * 0.68, cab * 0.5, 1.5)
    // bak
    body(c, x0, by, wid, bh, 2.5, fill, ink)
    if (loaded) {
      loadHeap(c, x0 + 2.5, by + 2.5, wid - 5, bh - 4.5, fill, ink)
    } else {
      // bak kosong: interior gelap cekung + rim terang kiri-atas
      const sb = c.shadowBlur
      c.shadowBlur = 0
      rr(c, x0 + 3, by + 2.5, wid - 6, bh - 4.5, 2)
      c.fillStyle = 'rgba(0,0,0,0.4)'
      c.fill()
      c.strokeStyle = 'rgba(255,255,255,0.2)'
      c.lineWidth = 1
      c.stroke()
      c.shadowBlur = sb
      c.lineWidth = 1.5
      c.strokeStyle = ink
    }
  }
}

const DRAW: Record<IconKind, Draw> = {
  dump_truck_large: truck(34, 22, 0.24),
  dump_truck_mid: truck(30, 19, 0.26),
  dump_truck_onroad: truck(34, 14, 0.22, false),
  excavator: (c, _l, fill, ink) => {
    // dua track di sisi, lalu rumah putar (badan) + lengan + bucket ke depan
    track(c, 7, 16, 7, 26, ink)
    track(c, 34, 16, 7, 26, ink)
    body(c, 13, 18, 22, 22, 4, fill, ink) // rumah/house
    body(c, 20, 5, 8, 16, 2, fill, ink) // lengan boom
    glass(c, 16, 22, 10, 9, 1.5) // kabin operator
    const sb = c.shadowBlur
    c.shadowBlur = 0
    rr(c, 16, 2, 16, 6, 2) // bucket
    c.fillStyle = ink
    c.fill()
    c.shadowBlur = sb
  },
  dozer: (c, _l, fill, ink) => {
    track(c, 8, 12, 7, 28, ink)
    track(c, 33, 12, 7, 28, ink)
    body(c, 15, 15, 18, 23, 3, fill, ink)
    glass(c, 19, 24, 10, 9, 1.5)
    const sb = c.shadowBlur
    c.shadowBlur = 0
    rr(c, 8, 6, 32, 5, 1.5) // blade depan
    c.fillStyle = ink
    c.fill()
    c.shadowBlur = sb
  },
  grader: (c, _l, fill, ink) => {
    track(c, 15, 34, 18, 8, ink) // roda belakang ganda
    body(c, 19, 6, 10, 32, 3, fill, ink)
    glass(c, 20.5, 10, 7, 7, 1.5)
    const sb = c.shadowBlur
    c.shadowBlur = 0
    c.save()
    c.translate(24, 26)
    c.rotate(-0.4)
    rr(c, -14, -2, 28, 4, 1) // moldboard/blade miring
    c.fillStyle = ink
    c.fill()
    c.restore()
    c.shadowBlur = sb
  },
  water_truck: (c, _l, fill, ink) => {
    const ww = 3.4
    track(c, 14, 16, ww, 24, ink)
    track(c, 30.6, 16, ww, 24, ink)
    body(c, 16, 6, 16, 9, 2, fill, ink) // kabin
    glass(c, 18.5, 8.5, 11, 4.5, 1.2)
    body(c, 15, 16, 18, 25, 8, fill, ink) // tangki air (kapsul)
  },
  fuel_truck: (c, _l, fill, ink) => {
    const ww = 3.2
    track(c, 15, 16, ww, 23, ink)
    track(c, 29.8, 16, ww, 23, ink)
    body(c, 17, 6, 14, 9, 2, fill, ink)
    glass(c, 19, 8.5, 10, 4.5, 1.2)
    body(c, 16, 16, 16, 24, 7, fill, ink) // tangki BBM
    const sb = c.shadowBlur
    c.shadowBlur = 0
    c.strokeStyle = ink // garis sabuk tangki
    c.lineWidth = 1.2
    for (const ty of [22, 28, 34]) {
      c.beginPath()
      c.moveTo(17.5, ty)
      c.lineTo(30.5, ty)
      c.stroke()
    }
    c.shadowBlur = sb
    c.lineWidth = 1.5
  },
  light_vehicle: (c, _l, fill, ink) => {
    body(c, 17, 11, 14, 26, 5, fill, ink)
    glass(c, 19, 15, 10, 9, 2) // kaca depan besar (LV)
  },
}

// -------- sprite SVG unit (dimuat async, lalu ikon didaftar ulang) --------
const sprites: Partial<Record<IconKind, HTMLImageElement>> = {}
let spritesPromise: Promise<void> | null = null

function spritesReady() {
  return ICON_KINDS.every((k) => sprites[k])
}

function loadSprites(): Promise<void> {
  if (spritesPromise) return spritesPromise
  spritesPromise = Promise.all(
    ICON_KINDS.map(
      (kind) =>
        new Promise<void>((resolve) => {
          const img = new Image()
          img.onload = () => {
            sprites[kind] = img
            resolve()
          }
          img.onerror = () => resolve()
          img.src = `data:image/svg+xml;utf8,${encodeURIComponent(SPRITE_SVGS[kind])}`
        }),
    ),
  ).then(() => undefined)
  return spritesPromise
}

/** Gambar sprite unit pas di kotak ikon (jaga rasio, ngadep atas); pile kalau dump truck bermuatan. */
function drawSprite(c: CanvasRenderingContext2D, img: HTMLImageElement, withPile: boolean, ink: string) {
  const box = SIZE - 7
  const s = box / Math.max(img.width, img.height)
  const w = img.width * s
  const h = img.height * s
  const x = (SIZE - w) / 2
  const y = (SIZE - h) / 2
  c.drawImage(img, x, y, w, h) // ikut halo bayangan dari makeIcon
  if (withPile) {
    // pile material (gelap seperti batubara) di dalam bak = bagian bawah truk
    loadHeap(c, x + w * 0.17, y + h * 0.44, w * 0.66, h * 0.44, ink, ink)
  }
}

/**
 * Cakram status di bawah sprite: sprite tetap warna aslinya (truk kuning), status terbaca dari cakram + cincin
 * tebal warna status + lencana. Cincin tebal supaya warna tetap kelihatan di sela sprite saat zoom jauh.
 */
function statusDisc(c: CanvasRenderingContext2D, fill: string) {
  c.save()
  c.shadowBlur = 0
  c.beginPath()
  c.arc(SIZE / 2, SIZE / 2, SIZE / 2 - 3.5, 0, Math.PI * 2)
  c.globalAlpha = 0.5
  c.fillStyle = fill
  c.fill()
  c.globalAlpha = 1
  c.lineWidth = 4
  c.strokeStyle = fill
  c.stroke()
  c.restore()
}

function statusFill(colors: ThemeColors, s: UnitStatus): string {
  switch (s) {
    case 'operating':
      return colors['st-operating']
    case 'delay':
      return colors['st-delay']
    case 'standby':
      return colors['st-standby']
    case 'breakdown':
    case 'maintenance':
      return colors['st-breakdown']
    case 'offline':
      return colors['st-offline']
  }
}

function makeIcon(kind: IconKind, status: UnitStatus, loaded: boolean, colors: ThemeColors): ImageData {
  const scale = ICON_SCALE
  const cv = document.createElement('canvas')
  cv.width = SIZE * scale
  cv.height = SIZE * scale
  const c = cv.getContext('2d') as CanvasRenderingContext2D
  c.scale(scale, scale)
  c.lineJoin = 'round'
  if (status === 'offline') c.globalAlpha = 0.55
  // halo gelap supaya terbaca di atas basemap
  c.shadowColor = 'rgba(0,0,0,0.65)'
  c.shadowBlur = 3
  c.strokeStyle = colors.ink
  c.lineWidth = 1.5
  const sprite = sprites[kind]
  if (sprite) {
    if (status !== 'offline') statusDisc(c, statusFill(colors, status))
    // pile selalu gelap (material), bukan warna teks: di tema gelap ink = terang dan pile jadi tidak kelihatan
    drawSprite(c, sprite, kind.startsWith('dump_truck') && loaded, colors['sign-ink'])
  } else {
    DRAW[kind](c, loaded, statusFill(colors, status), colors.ink)
  }
  c.shadowBlur = 0
  if (status === 'offline') {
    c.globalAlpha = 1
    c.setLineDash([3, 3])
    c.strokeStyle = colors['ink-2']
    c.beginPath()
    c.arc(SIZE / 2, SIZE / 2, SIZE / 2 - 2, 0, Math.PI * 2)
    c.stroke()
  }
  return c.getImageData(0, 0, cv.width, cv.height)
}

/**
 * Lencana status (tidak ikut berputar): cakram penuh warna status + simbol gelap, jam pasir delay,
 * jeda standby, kunci pas breakdown. Sama dengan ikon di Legenda (`STATUS_GLYPH` di map-controls).
 */
function makeBadge(status: UnitStatus, colors: ThemeColors): ImageData {
  const scale = 2
  const S = 16
  const cv = document.createElement('canvas')
  cv.width = S * scale
  cv.height = S * scale
  const c = cv.getContext('2d') as CanvasRenderingContext2D
  c.scale(scale, scale)
  c.beginPath()
  c.arc(S / 2, S / 2, S / 2 - 1, 0, Math.PI * 2)
  c.fillStyle = statusFill(colors, status)
  c.fill()
  c.lineWidth = 1.5
  c.strokeStyle = colors.bg
  c.stroke()
  c.strokeStyle = colors['accent-ink']
  c.fillStyle = colors['accent-ink']
  c.lineWidth = 1.6
  c.beginPath()
  if (status === 'delay') {
    c.moveTo(5, 4)
    c.lineTo(11, 4)
    c.lineTo(5, 12)
    c.lineTo(11, 12)
    c.closePath()
    c.stroke()
  } else if (status === 'standby') {
    c.fillRect(5.2, 4.5, 2, 7)
    c.fillRect(8.8, 4.5, 2, 7)
  } else if (status === 'breakdown' || status === 'maintenance') {
    c.moveTo(4.5, 11.5)
    c.lineTo(10, 6)
    c.stroke()
    c.beginPath()
    c.arc(10.5, 5.5, 2.4, 0, Math.PI * 2)
    c.stroke()
  } else {
    c.arc(S / 2, S / 2, 2, 0, Math.PI * 2)
    c.fill()
  }
  return c.getImageData(0, 0, cv.width, cv.height)
}

const pixels = (cv: HTMLCanvasElement): ImageData =>
  (cv.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, cv.width, cv.height)

/** Rambu batas speed: lingkaran putih tepi merah (angka diisi layer teks). */
function makeSign(colors: ThemeColors): HTMLCanvasElement {
  const scale = 2
  const S = 26
  const cv = document.createElement('canvas')
  cv.width = S * scale
  cv.height = S * scale
  const c = cv.getContext('2d') as CanvasRenderingContext2D
  c.scale(scale, scale)
  c.beginPath()
  c.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2)
  c.fillStyle = colors['sign-face']
  c.shadowColor = 'rgba(0,0,0,0.5)'
  c.shadowBlur = 2
  c.fill()
  c.shadowBlur = 0
  c.lineWidth = 3
  c.strokeStyle = colors['sign-rim']
  c.stroke()
  return cv
}

/** Simbol rambu peringatan per jenis (teks canvas, font browser: tidak butuh glyph peta). */
const SIGN_GLYPH: Record<string, string> = {
  uphill: '▲',
  downhill: '▼',
  sharp_curve: '↱',
  intersection: '+',
  equipment_area: 'EX',
  dust: '≋',
  no_overtaking: '⇉',
  text: 'i',
}

/** Rambu jalan selain batas speed: stop = segi delapan merah, lainnya = belah ketupat kuning tepi gelap. */
function makeRoadSign(colors: ThemeColors, type: string): HTMLCanvasElement {
  const scale = 2
  const S = 26
  const cv = document.createElement('canvas')
  cv.width = S * scale
  cv.height = S * scale
  const c = cv.getContext('2d') as CanvasRenderingContext2D
  c.scale(scale, scale)
  const m = S / 2
  c.beginPath()
  if (type === 'stop') {
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 + (i * Math.PI) / 4
      c.lineTo(m + (m - 1.5) * Math.cos(a), m + (m - 1.5) * Math.sin(a))
    }
  } else {
    c.moveTo(m, 1.5)
    c.lineTo(S - 1.5, m)
    c.lineTo(m, S - 1.5)
    c.lineTo(1.5, m)
  }
  c.closePath()
  c.fillStyle = type === 'stop' ? colors['sign-rim'] : colors['st-delay']
  c.shadowColor = 'rgba(0,0,0,0.5)'
  c.shadowBlur = 2
  c.fill()
  c.shadowBlur = 0
  c.lineWidth = 1.5
  c.strokeStyle = type === 'stop' ? colors['sign-face'] : colors['sign-ink']
  c.stroke()
  const glyph = type === 'stop' ? 'STOP' : (SIGN_GLYPH[type] ?? '!')
  c.fillStyle = type === 'stop' ? colors['sign-face'] : colors['sign-ink']
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  const size = type === 'stop' ? 6.5 : glyph.length > 1 ? 7.5 : 11
  c.font = `700 ${size}px system-ui, sans-serif`
  c.fillText(glyph, m, m + 0.5)
  return cv
}

/** Ikon rambu yang sama persis dengan di peta, sebagai data URL untuk UI (pilihan jenis rambu). */
export function signIconUrl(type: string, colors: ThemeColors): string {
  return (type === 'speed_limit' ? makeSign(colors) : makeRoadSign(colors, type)).toDataURL()
}

/** Patok KM: kotak gelap kecil (angka diisi layer teks). */
function makeKmPost(colors: ThemeColors, major: boolean): ImageData {
  const scale = 2
  const W = major ? 40 : 34
  const H = major ? 18 : 15
  const cv = document.createElement('canvas')
  cv.width = W * scale
  cv.height = H * scale
  const c = cv.getContext('2d') as CanvasRenderingContext2D
  c.scale(scale, scale)
  c.fillStyle = colors.ink
  c.beginPath()
  c.roundRect(1, 1, W - 2, H - 2, 2)
  c.fill()
  return c.getImageData(0, 0, cv.width, cv.height)
}

/**
 * Hexagon way point: wajah warna token pilihan, tepi warna latar supaya terbaca di atas jalan dan citra.
 * Satu gambar per warna (`wp-<token>`), dibuat saat dipakai lewat `styleimagemissing`.
 */
function makeWaypoint(colors: ThemeColors, token: WaypointColor): ImageData {
  const scale = 2
  const R = 9
  const S = (R + 2) * 2
  const cv = document.createElement('canvas')
  cv.width = S * scale
  cv.height = S * scale
  const c = cv.getContext('2d') as CanvasRenderingContext2D
  c.scale(scale, scale)
  c.beginPath()
  // sudut datar di atas: titik pertama di 30 derajat, hexagon berdiri seperti rambu
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 180) * (30 + i * 60)
    const x = S / 2 + R * Math.cos(a)
    const y = S / 2 + R * Math.sin(a)
    if (i === 0) c.moveTo(x, y)
    else c.lineTo(x, y)
  }
  c.closePath()
  c.fillStyle = colors[token]
  c.fill()
  c.strokeStyle = colors.bg
  c.lineWidth = 2
  c.stroke()
  return c.getImageData(0, 0, cv.width, cv.height)
}

/** ID gambar hexagon way point untuk `icon-image`. */
export const waypointIconId = (token: string) => `wp-${token}`

/** Arsir diagonal 45 derajat untuk area terlarang. */
function makeHatch(colors: ThemeColors): ImageData {
  const S = 12
  const cv = document.createElement('canvas')
  cv.width = S
  cv.height = S
  const c = cv.getContext('2d') as CanvasRenderingContext2D
  c.strokeStyle = colors['st-breakdown']
  c.globalAlpha = 0.35
  c.lineWidth = 1.5
  c.beginPath()
  c.moveTo(0, S)
  c.lineTo(S, 0)
  c.moveTo(-S / 2, S / 2)
  c.lineTo(S / 2, -S / 2)
  c.moveTo(S / 2, S * 1.5)
  c.lineTo(S * 1.5, S / 2)
  c.stroke()
  return c.getImageData(0, 0, S, S)
}

/** Kamera CCTV kecil. */
function makeCamera(colors: ThemeColors): ImageData {
  const scale = 2
  const S = 18
  const cv = document.createElement('canvas')
  cv.width = S * scale
  cv.height = S * scale
  const c = cv.getContext('2d') as CanvasRenderingContext2D
  c.scale(scale, scale)
  c.fillStyle = colors['surface-3']
  c.strokeStyle = colors.ink
  c.lineWidth = 1.2
  c.beginPath()
  c.roundRect(1, 1, S - 2, S - 2, 3)
  c.fill()
  c.stroke()
  c.fillStyle = colors.ink
  c.fillRect(4, 6.5, 7, 5)
  c.beginPath()
  c.moveTo(11, 9)
  c.lineTo(14.5, 6.5)
  c.lineTo(14.5, 11.5)
  c.closePath()
  c.fill()
  return c.getImageData(0, 0, cv.width, cv.height)
}

export function iconId(kind: string, status: string, loaded: boolean) {
  return `u-${kind}-${status}-${loaded ? 'l' : 'e'}`
}

type MapImage = { data: ImageData; pixelRatio: number }

/** Pembuat tiap gambar peta per id. Digambar hanya saat dipakai (lihat `registerImages`). */
const MAKERS = new Map<string, (c: ThemeColors) => MapImage>()
for (const kind of ICON_KINDS) {
  for (const st of STATUSES) {
    for (const loaded of [true, false]) {
      if (!loaded && !kind.startsWith('dump_truck')) continue
      MAKERS.set(iconId(kind, st, loaded), (c) => ({
        data: makeIcon(kind, st, loaded, c),
        pixelRatio: ICON_SCALE,
      }))
    }
  }
}
for (const st of STATUSES) MAKERS.set(`badge-${st}`, (c) => ({ data: makeBadge(st, c), pixelRatio: 2 }))
MAKERS.set('sign', (c) => ({ data: pixels(makeSign(c)), pixelRatio: 2 }))
for (const t of [...Object.keys(SIGN_GLYPH), 'stop'])
  MAKERS.set(`sign-${t}`, (c) => ({ data: pixels(makeRoadSign(c, t)), pixelRatio: 2 }))
MAKERS.set('km', (c) => ({ data: makeKmPost(c, false), pixelRatio: 2 }))
MAKERS.set('km-major', (c) => ({ data: makeKmPost(c, true), pixelRatio: 2 }))
MAKERS.set('hatch', (c) => ({ data: makeHatch(c), pixelRatio: 1 }))
for (const t of WAYPOINT_COLORS)
  MAKERS.set(waypointIconId(t), (c) => ({ data: makeWaypoint(c, t), pixelRatio: 2 }))
MAKERS.set('camera', (c) => ({ data: makeCamera(c), pixelRatio: 2 }))

/** Gambar yang sudah jadi, per tema, dipakai ulang semua peta selama sesi (menggambar ~80 ikon ~250 ms). */
const cache = new Map<string, MapImage>()
const mapColors = new WeakMap<MlMap, { colors: ThemeColors; key: string }>()

function imageFor(id: string, colors: ThemeColors, key: string): MapImage | undefined {
  const k = `${key}|${id}`
  let img = cache.get(k)
  if (!img) {
    img = MAKERS.get(id)?.(colors)
    if (img) cache.set(k, img)
  }
  return img
}

/**
 * Sprite SVG unit dimuat async. Sebelum siap, makeIcon memakai fallback canvas yang lalu
 * ter-cache; begitu sprite siap, buang cache ikon unit itu dan segarkan gambarnya di peta.
 */
function refreshUnitIcons(map: MlMap) {
  for (const k of cache.keys()) {
    if (k.slice(k.indexOf('|') + 1).startsWith('u-')) cache.delete(k)
  }
  const cur = mapColors.get(map)
  if (!cur) return
  try {
    for (const id of MAKERS.keys()) {
      if (!id.startsWith('u-') || !map.hasImage(id)) continue
      const img = imageFor(id, cur.colors, cur.key)
      if (img) map.updateImage(id, img.data)
    }
    map.triggerRepaint()
  } catch {
    // peta sudah dibuang (mis. ganti tema) sebelum sprite selesai dimuat
  }
}

/**
 * Daftarkan gambar peta (atau perbarui saat tema berubah). Gambar baru dibuat saat layer memintanya
 * (`styleimagemissing`), jadi cuma ikon yang benar-benar tampil yang digambar.
 */
export function registerImages(map: MlMap, colors: ThemeColors) {
  const key = Object.values(colors).join(',')
  const first = !mapColors.has(map)
  mapColors.set(map, { colors, key })
  if (!spritesReady()) void loadSprites().then(() => refreshUnitIcons(map))
  if (first) {
    map.on('styleimagemissing', (e: { id: string }) => {
      const cur = mapColors.get(map)
      const img = cur && imageFor(e.id, cur.colors, cur.key)
      if (img && !map.hasImage(e.id)) map.addImage(e.id, img.data, { pixelRatio: img.pixelRatio })
    })
    return
  }
  for (const id of MAKERS.keys()) {
    if (!map.hasImage(id)) continue
    const img = imageFor(id, colors, key)
    if (img) map.updateImage(id, img.data)
  }
}
