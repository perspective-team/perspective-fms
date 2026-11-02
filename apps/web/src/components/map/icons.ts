'use client'

/**
 * Ikon alat tampak atas, digambar di canvas per status (warna dari token) dan didaftarkan ke MapLibre.
 * Ikon menghadap utara (atas), diputar sesuai heading oleh layer. Truk bermuatan: bak terisi; kosong: outline.
 */
import type { UnitStatus } from '@fms/shared'
import type { Map as MlMap } from 'maplibre-gl'
import type { ThemeColors } from '@/lib/theme-colors'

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

/** Truk tampak atas: kabin di depan (atas), bak di belakang. */
function truck(len: number, wid: number, cabRatio: number, side = true): Draw {
  return (c, loaded, fill, ink) => {
    const x0 = (SIZE - wid) / 2
    const y0 = (SIZE - len) / 2
    const cab = len * cabRatio
    // kabin
    rr(c, x0 + (side ? 0 : wid * 0.1), y0, side ? wid * 0.42 : wid * 0.8, cab, 2)
    c.fillStyle = fill
    c.fill()
    c.stroke()
    // bak
    rr(c, x0, y0 + cab + 1.5, wid, len - cab - 1.5, 2.5)
    if (loaded) {
      c.fillStyle = fill
      c.fill()
      c.stroke()
      // gundukan muatan
      c.beginPath()
      c.moveTo(x0 + 3, y0 + cab + 6)
      c.lineTo(SIZE / 2, y0 + len - 4)
      c.lineTo(x0 + wid - 3, y0 + cab + 6)
      c.strokeStyle = ink
      c.globalAlpha = 0.35
      c.stroke()
      c.globalAlpha = 1
    } else {
      c.fillStyle = 'rgba(0,0,0,0.35)'
      c.fill()
      c.lineWidth = 3
      c.strokeStyle = fill
      c.stroke()
      c.lineWidth = 1.5
      c.strokeStyle = ink
      rr(c, x0 - 0.75, y0 + cab + 0.75, wid + 1.5, len - cab, 3)
      c.stroke()
    }
  }
}

const DRAW: Record<IconKind, Draw> = {
  dump_truck_large: truck(34, 22, 0.24),
  dump_truck_mid: truck(30, 19, 0.26),
  dump_truck_onroad: truck(34, 14, 0.22, false),
  excavator: (c, _l, fill) => {
    // badan + lengan + bucket (lengan ke depan/atas)
    rr(c, 12, 20, 24, 20, 4)
    c.fillStyle = fill
    c.fill()
    c.stroke()
    rr(c, 21, 4, 6, 18, 2)
    c.fill()
    c.stroke()
    rr(c, 16, 2, 16, 6, 2)
    c.fill()
    c.stroke()
  },
  dozer: (c, _l, fill) => {
    rr(c, 14, 14, 20, 24, 3)
    c.fillStyle = fill
    c.fill()
    c.stroke()
    rr(c, 9, 7, 30, 5, 1.5)
    c.fill()
    c.stroke()
  },
  grader: (c, _l, fill) => {
    rr(c, 19, 4, 10, 40, 3)
    c.fillStyle = fill
    c.fill()
    c.stroke()
    c.save()
    c.translate(24, 24)
    c.rotate(-0.4)
    rr(c, -13, -2, 26, 4, 1)
    c.fill()
    c.stroke()
    c.restore()
  },
  water_truck: (c, _l, fill) => {
    rr(c, 16, 6, 16, 8, 2)
    c.fillStyle = fill
    c.fill()
    c.stroke()
    rr(c, 15, 16, 18, 26, 9)
    c.fill()
    c.stroke()
  },
  fuel_truck: (c, _l, fill, ink) => {
    rr(c, 17, 6, 14, 8, 2)
    c.fillStyle = fill
    c.fill()
    c.stroke()
    rr(c, 16, 16, 16, 24, 7)
    c.fill()
    c.stroke()
    c.beginPath()
    c.moveTo(18, 28)
    c.lineTo(30, 28)
    c.strokeStyle = ink
    c.stroke()
  },
  light_vehicle: (c, _l, fill) => {
    rr(c, 17, 12, 14, 24, 4)
    c.fillStyle = fill
    c.fill()
    c.stroke()
  },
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
  DRAW[kind](c, loaded, statusFill(colors, status), colors.ink)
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

/** Lencana kecil status (tidak ikut berputar): jam pasir delay, jeda standby, kunci pas breakdown. */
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
  c.fillStyle = colors.bg
  c.fill()
  c.lineWidth = 1.5
  c.strokeStyle = statusFill(colors, status)
  c.stroke()
  c.strokeStyle = colors.ink
  c.fillStyle = colors.ink
  c.lineWidth = 1.4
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

/** Rambu batas speed: lingkaran putih tepi merah (angka diisi layer teks). */
function makeSign(colors: ThemeColors): ImageData {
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
  return c.getImageData(0, 0, cv.width, cv.height)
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
MAKERS.set('sign', (c) => ({ data: makeSign(c), pixelRatio: 2 }))
MAKERS.set('km', (c) => ({ data: makeKmPost(c, false), pixelRatio: 2 }))
MAKERS.set('km-major', (c) => ({ data: makeKmPost(c, true), pixelRatio: 2 }))
MAKERS.set('hatch', (c) => ({ data: makeHatch(c), pixelRatio: 1 }))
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
 * Daftarkan gambar peta (atau perbarui saat tema berubah). Gambar baru dibuat saat layer memintanya
 * (`styleimagemissing`), jadi cuma ikon yang benar-benar tampil yang digambar.
 */
export function registerImages(map: MlMap, colors: ThemeColors) {
  const key = Object.values(colors).join(',')
  const first = !mapColors.has(map)
  mapColors.set(map, { colors, key })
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
