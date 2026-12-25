import { DEFAULT_LOAD_MIN, fmtNumber, urgentProgressPct } from '@fms/domain'
import { HAUL_TYPE_LABEL } from '@/lib/haul-plan'
import { tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { GF_TYPE_DOT, type GfProps, gfTypeLabel } from './labels'

/** Panel info geofence untuk Site Editor tampilan View (baca saja). */
export function GeofenceInfo({
  props: p,
  materialName,
  pairName,
}: {
  props: GfProps
  materialName?: string
  /** kotak antrian: nama area kerjanya; area kerja: nama kotak antrian-nya (null = belum ada) */
  pairName?: string | null
}) {
  const rows: [string, string][] = [
    [tr('Tipe'), gfTypeLabel(p)],
    [tr('Status'), p.isActive ? tr('Aktif') : tr('Nonaktif')],
  ]
  if (p.type === 'destination') rows.push([tr('Area kerja'), pairName ?? p.parentId ?? '-'])
  if (p.type === 'loading' || p.type === 'dumping')
    rows.push([tr('Kotak antrian'), pairName ?? tr('Belum punya kotak antrian')])
  if (p.materialCode) rows.push([tr('Material'), materialName ?? p.materialCode])
  if (p.type === 'loading')
    rows.push([
      tr('Waktu muat'),
      tr('{0} mnt per truk', fmtNumber(p.loadMin ?? DEFAULT_LOAD_MIN, 1)) +
        (p.loadMin == null ? ` (${tr('bawaan')})` : ''),
    ])
  if (p.type === 'dumping' && p.haulType) rows.push([tr('Jenis hauling'), HAUL_TYPE_LABEL[p.haulType]])
  if (p.speedLimitKmh) rows.push([tr('Batas speed'), tr('{0} km/jam', p.speedLimitKmh)])
  const t = p.urgent ? p.urgentTarget : null
  if (t) {
    const d = t.unit === 'rit' ? 0 : 1
    const done = p.urgentProgress ?? { rit: 0, volume: 0 }
    const got = t.unit === 'rit' ? done.rit : done.volume
    rows.push([
      tr('Target'),
      p.urgentClosedByTarget
        ? tr('Ditutup otomatis: target {0} tercapai.', fmtNumber(t.value, d))
        : tr(
            'Capaian {0} dari {1} ({2}%)',
            fmtNumber(got, d),
            fmtNumber(t.value, d),
            urgentProgressPct(t, done),
          ),
    ])
  }
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line-subtle px-4 py-3">
        <h2 className="flex items-center gap-2 text-section font-semibold text-ink">
          <span className={cn('size-2.5 rounded-full', GF_TYPE_DOT[p.type])} aria-hidden />
          {p.name}
        </h2>
        <p className="text-label text-ink-3">{p.id}</p>
      </div>
      <dl className="flex flex-col gap-2 px-4 py-4 text-dense">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt className="text-label text-ink-3">{k}</dt>
            <dd className="text-ink">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
