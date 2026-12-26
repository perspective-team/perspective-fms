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

/** Peta kecil satu site: gambar peta bawaan + jalan dan area dari database site itu. Bukan data live. */
export function SitePreview({ id, name }: { id: string; name: string }) {
  const theme = useTheme()
  const { data, isPending } = useQuery({
    queryKey: ['site-preview', id],
    queryFn: () => api<Preview>(`/${id}/api/site/preview`),
    staleTime: 300_000,
  })
  if (isPending) return <Skeleton className="aspect-video" />
  if (!data?.viewBox)
    return (
      <div className={`${FRAME} flex items-center justify-center text-dense text-ink-2`}>
        {data ? tr('Site ini belum punya peta.') : tr('Peta belum bisa dimuat.')}
      </div>
    )
  const image = `/${id}/api/map/site/basemap-${theme}.webp`
  return (
    <figure className="flex flex-col gap-2">
      <div className={FRAME}>
        {/* gambar petanya tidak selebar kartu: sisi kosongnya diisi gambar yang sama, dikaburkan */}
        {data.image ? (
          <img src={image} alt="" className="absolute inset-0 size-full scale-110 object-cover blur-md" />
        ) : null}
        <svg
          viewBox={data.viewBox.join(' ')}
          role="img"
          aria-label={tr('Peta {0}', name)}
          className="absolute inset-0 size-full"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {data.image ? (
            <image
              href={image}
              x={data.image[0]}
              y={data.image[1]}
              width={data.image[2]}
              height={data.image[3]}
              preserveAspectRatio="none"
            />
          ) : null}
          <path
            d={data.roads}
            className="stroke-road-casing"
            strokeWidth={4}
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={data.roads}
            className="stroke-road-fill"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
          {data.areas.map((a) => (
            <g key={a.kind} className={AREA[a.kind].text} stroke="currentColor">
              <path
                d={a.shape}
                fill="currentColor"
                fillOpacity={0.35}
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
              <path d={a.dots} strokeWidth={7} vectorEffect="non-scaling-stroke" />
            </g>
          ))}
        </svg>
      </div>
      <figcaption>
        <ul className="flex gap-4 text-dense text-ink-2">
          {data.areas.map((a) => (
            <li key={a.kind} className="flex items-center gap-1.5">
              <span className={`size-2 rounded-full ${AREA[a.kind].dot}`} aria-hidden />
              {AREA[a.kind].label}
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  )
}
