import 'server-only'
import { TZDate } from '@date-fns/tz'
import { chainOffsetAt, dist, formatSta, LocalProjection, siteTimeZone } from '@fms/domain'
import type { SignType } from '@fms/shared'
import { siteFiles } from '@fms/shared/master'
import { format } from 'date-fns'
import { tr } from '@/lib/i18n'
import { db } from '../../db'
import { AppError } from '../../http'
import { guessSignType, limitFromText, parseDxf } from './dxf-import'
import type { ImportInput } from './road-signs.schema'
import { checkSign, SIGN_SNAP_M } from './road-signs.service'
import * as repo from './roads.repository'
import { announce } from './roads.service'

/**
 * Baris lebih jauh dari ini dari titik tengah site semua = sistem koordinat salah. Setengah diagonal peta site
 * aktif, minimal 2 km (bka 6,4 x 4,7 km = 4 km; MBMA 43 x 24 km = 25 km).
 */
function siteRadiusM(): number {
  const [w, h] = (siteFiles.meta() as { size_m?: [number, number] }).size_m ?? [4000, 4000]
  return Math.max(2000, Math.hypot(w, h) / 2)
}

export type PreviewRow = {
  n: number
  kind: 'sign' | 'sta'
  block: string | null
  signType: SignType | null
  speedLimitKmh: number | null
  label: string | null
  /** teks CAD terdekat apa adanya (klien menghitung ulang batas/label saat pemetaan blok diubah) */
  text: string | null
  lon: number
  lat: number
  segmentId: string | null
  road: string | null
  distM: number | null
  /** far = lebih dari 30 m dari jalan aktif, unmapped = blok tanpa jenis, no_limit = batas speed tanpa angka */
  status: 'ok' | 'far' | 'unmapped' | 'no_limit'
}

export type Preview = {
  rows: PreviewRow[]
  blocks: { block: string; signType: SignType | null; count: number }[]
  skipped: number
  outside: boolean
}

const round7 = (v: number) => Math.round(v * 1e7) / 1e7
const round1 = (v: number) => Math.round(v * 10) / 10

/** Pratinjau import: tidak menulis apa pun. */
export async function previewDxf(text: string, epsg: number): Promise<Preview> {
  const { candidates, skipped } = parseDxf(text)
  const proj = new LocalProjection(siteFiles.meta().center)
  const SITE_RADIUS_M = siteRadiusM()
  return db().begin(async (tx) => {
    const ll = await repo.toWgs84(tx, candidates, epsg)
    const memory = await repo.dxfBlockMappings(tx)
    const rows: PreviewRow[] = []
    let inside = false
    // shortcut: satu query per baris (maks 500); gabung jadi satu query kalau file besar jadi lambat
    for (const [i, c] of candidates.entries()) {
      const p = ll[i] ?? { lon: Number.NaN, lat: Number.NaN }
      const valid = Number.isFinite(p.lon) && Number.isFinite(p.lat)
      if (valid && dist(proj.toXY(p.lon, p.lat), { x: 0, y: 0 }) <= SITE_RADIUS_M) inside = true
      const near = valid ? await repo.nearestSegment(tx, p.lon, p.lat, SITE_RADIUS_M) : null
      const signType =
        c.kind === 'sign' && c.block
          ? ((memory.get(c.block) as SignType | undefined) ?? guessSignType(c.block))
          : null
      const speedLimitKmh = signType === 'speed_limit' ? limitFromText(c.text) : null
      const far = !near || near.distM > SIGN_SNAP_M
      rows.push({
        n: i + 1,
        kind: c.kind,
        block: c.block,
        signType,
        speedLimitKmh,
        label: signType === 'speed_limit' ? null : c.text,
        text: c.text,
        lon: valid ? round7(p.lon) : 0,
        lat: valid ? round7(p.lat) : 0,
        segmentId: near?.segmentId ?? null,
        road: near?.roadCode ?? null,
        distM: near ? round1(near.distM) : null,
        status: far
          ? 'far'
          : c.kind === 'sta'
            ? 'ok'
            : !signType
              ? 'unmapped'
              : signType === 'speed_limit' && speedLimitKmh === null
                ? 'no_limit'
                : 'ok',
      })
    }
    const blocks = new Map<string, { block: string; signType: SignType | null; count: number }>()
    for (const r of rows) {
      if (r.kind !== 'sign' || !r.block) continue
      const b = blocks.get(r.block) ?? { block: r.block, signType: r.signType, count: 0 }
      b.count++
      blocks.set(r.block, b)
    }
    return {
      rows,
      blocks: [...blocks.values()].sort((a, b) => a.block.localeCompare(b.block)),
      skipped,
      outside: !inside,
    }
  })
}

/** Simpan baris pratinjau dalam satu transaksi; satu baris salah = semua ditolak. */
export async function importDxf(
  input: ImportInput,
  actor: string,
): Promise<{ batch: string; ids: string[] }> {
  const batch = `DXF-${format(new TZDate(Date.now(), siteTimeZone()), 'yyyyMMddHHmmss')}`
  const out = await db().begin(async (tx) => {
    await repo.lockIds(tx)
    const ids: string[] = []
    const segments = new Set<string>()
    for (const [i, it] of input.items.entries()) {
      const invalid = (why: string) =>
        new AppError(
          400,
          'DXF_ROW_INVALID',
          tr('Baris {0} tidak valid: {1}. Pratinjau ulang lalu simpan.', i + 1, why),
        )
      const at = await repo.nearestSegment(tx, it.lon, it.lat, SIGN_SNAP_M)
      if (!at) throw invalid(tr('lebih dari 30 m dari jalan'))
      const props = { batch, block: it.block }
      if (it.kind === 'sign') {
        if (!it.signType) throw invalid(tr('jenis rambu belum dipilih'))
        let rule: ReturnType<typeof checkSign>
        try {
          rule = checkSign({ signType: it.signType, speedLimitKmh: it.speedLimitKmh, label: it.label })
        } catch (e) {
          throw invalid(e instanceof Error ? e.message : String(e))
        }
        // import ulang file yang sama: rambu yang sudah ada dipakai, bukan dibuat kembar
        const same = await repo.samePointAt(tx, { ...at, kind: 'sign', signType: rule.signType })
        if (same) {
          ids.push(same.id)
          continue
        }
        const id = await repo.nextSignId(tx)
        await repo.insertSign(tx, {
          id,
          segmentId: at.segmentId,
          offsetM: at.offsetM,
          ...rule,
          direction: 'both',
          source: 'dxf',
          props,
          lon: at.lon,
          lat: at.lat,
          actor,
        })
        ids.push(id)
      } else {
        const same = await repo.samePointAt(tx, { ...at, kind: 'sta', signType: null })
        if (same) {
          ids.push(same.id)
          continue
        }
        const m = chainOffsetAt(await repo.roadChainSegments(tx, at.roadCode), at.segmentId, at.offsetM)
        const id = await repo.nextStaId(tx)
        await repo.insertSta(tx, {
          id,
          segmentId: at.segmentId,
          offsetM: at.offsetM,
          label: it.label || formatSta(m ?? at.offsetM),
          lon: at.lon,
          lat: at.lat,
          actor,
          source: 'dxf',
          props,
        })
        ids.push(id)
      }
      segments.add(at.segmentId)
    }
    await repo.audit(tx, actor, 'road_dxf_import', [...segments][0] ?? '', { batch, count: ids.length, ids })
    return { ids, segments: [...segments] }
  })
  await announce(out.segments, actor)
  return { batch, ids: out.ids }
}
