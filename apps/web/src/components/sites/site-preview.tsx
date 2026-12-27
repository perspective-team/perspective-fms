'use client'

import type { SitePreview as Preview } from '@fms/shared'
import { useQuery } from '@tanstack/react-query'
import { Skeleton } from '@/components/states/states'
import { api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { useTheme } from '@/lib/theme'

const AREA: Record<Preview['areas'][number]['kind'], { label: string; text: string; dot: string }> =
  localized({
    loading: { label: 'Loading', text: 'text-gf-loading', dot: 'bg-gf-loading' },
    dumping: { label: 'Dumping', text: 'text-gf-dumping', dot: 'bg-gf-dumping' },
  })
const FRAME = 'relative aspect-video overflow-hidden rounded-control border border-line bg-surface-2'

export function useSitePreview(id: string) {
  return useQuery({
    queryKey: ['site-preview', id],
    queryFn: () => api<Preview>(`/${id}/api/site/preview`),
    staleTime: 300_000,
  })
}

/** Gambar peta, jalan, dan area satu site, memenuhi kotak `relative` di luarnya. `line` = pengali tebal garis. */
export function SiteMap({
  id,
  name,
  map,
  line = 1,
}: {
  id: string
  name: string
  map: Preview
  line?: number
}) {
  const theme = useTheme()
  if (!map.viewBox) return null
  const image = `/${id}/api/map/site/basemap-${theme}.webp`
  return (
    <>
      {/* gambar petanya tidak selebar kartu: sisi kosongnya diisi gambar yang sama, dikaburkan */}
      {map.image ? (
        <img src={image} alt="" className="absolute inset-0 size-full scale-110 object-cover blur-md" />
      ) : null}
      <svg
        viewBox={map.viewBox.join(' ')}
        role="img"
        aria-label={tr('Peta {0}', name)}
        className="absolute inset-0 size-full"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {map.image ? (
          <image
            href={image}
            x={map.image[0]}
            y={map.image[1]}
            width={map.image[2]}
            height={map.image[3]}
            preserveAspectRatio="none"
          />
        ) : null}
        <path
          d={map.roads}
          className="stroke-road-casing"
          strokeWidth={4 * line}
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={map.roads}
          className="stroke-road-fill"
          strokeWidth={2 * line}
          vectorEffect="non-scaling-stroke"
        />
        {map.areas.map((a) => (
          <g key={a.kind} className={AREA[a.kind].text} stroke="currentColor">
            <path
              d={a.shape}
              fill="currentColor"
              fillOpacity={0.35}
              strokeWidth={line}
              vectorEffect="non-scaling-stroke"
            />
            <path d={a.dots} strokeWidth={7 * line} vectorEffect="non-scaling-stroke" />
          </g>
        ))}
      </svg>
    </>
  )
}

/** Peta kecil satu site: gambar peta bawaan + jalan dan area dari database site itu. Bukan data live. */
export function SitePreview({ id, name }: { id: string; name: string }) {
  const { data, isPending } = useSitePreview(id)
  if (isPending) return <Skeleton className="aspect-video" />
  if (!data?.viewBox)
    return (
      <div className={`${FRAME} flex items-center justify-center text-dense text-ink-2`}>
        {data ? tr('Site ini belum punya peta.') : tr('Peta belum bisa dimuat.')}
      </div>
    )
  return (
    <figure className="flex flex-col gap-2">
      <div className={FRAME}>
        <SiteMap id={id} name={name} map={data} />
      </div>
      <figcaption className="flex gap-4 text-dense text-ink-2">
        {data.areas.map((a) => (
          <span key={a.kind} className="flex items-center gap-1.5">
            <span className={`size-2 rounded-full ${AREA[a.kind].dot}`} aria-hidden />
            {AREA[a.kind].label}
          </span>
        ))}
      </figcaption>
    </figure>
  )
}
