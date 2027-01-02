'use client'

import type { AccessKey } from '@fms/shared'
import { ChevronLeft, FileSpreadsheet, Lock } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { useMemo } from 'react'
import { PageBody } from '@/components/shell/page-header'
import { PeriodRange } from '@/components/shell/period-range'
import { SiteLink as Link } from '@/components/site-link'
import { EmptyState } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { tr } from '@/lib/i18n'
import { siteNow } from '@/lib/live/store'
import { type PeriodValue, periodParams } from '@/lib/period-range'
import { useReadOnly } from '@/lib/read-only'
import { useSitePath, useSiteRouter } from '@/lib/site-router'
import { allowedTabs, pickPeriod, pickTab, TAB_LABEL } from '@/lib/units'
import { useMounted } from '@/lib/use-mounted'
import { TabFuel } from './tab-fuel'
import { TabHistory } from './tab-history'
import { TabMaintenance } from './tab-maintenance'
import { TabPerformance } from './tab-performance'
import { TabSafety } from './tab-safety'
import { UnitLiveColumn } from './unit-live-column'

/** Halaman detail unit: kolom kiri live, kanan periode + tab. Tab dan periode disimpan di URL. */
export function UnitDetailView({ unitId, keys }: { unitId: string; keys: AccessKey[] }) {
  const readOnly = useReadOnly()
  const sp = useSearchParams()
  const router = useSiteRouter()
  const path = useSitePath()
  const mounted = useMounted()
  const tabs = allowedTabs(keys)
  const tab = pickTab(sp.get('tab'), tabs)
  const spKey = sp.toString()
  // disimpan per isi URL: tautan lama (?period=7d) dihitung dari jam site sekali, bukan tiap render
  const period = useMemo(() => pickPeriod(new URLSearchParams(spKey), siteNow()), [spKey])

  const setTab = (value: string) => {
    const p = new URLSearchParams(sp)
    p.set('tab', value)
    router.replace(`/units/${unitId}?${p}`, { scroll: false })
  }
  const setPeriod = (v: PeriodValue) => {
    const p = new URLSearchParams(sp)
    for (const k of ['period', 'fromAt', 'toAt']) p.delete(k)
    for (const [k, val] of Object.entries(periodParams(v))) p.set(k, val)
    router.replace(`/units/${unitId}?${p}`, { scroll: false })
  }

  return (
    <PageBody className="gap-4">
      <Link href="/units" className="flex w-fit items-center gap-1 text-dense text-ink-2 hover:text-ink">
        <ChevronLeft className="size-4" aria-hidden /> {tr('Daftar unit')}
      </Link>

      {/* items-start: kartu kiri tidak ikut tinggi kolom kanan; tingginya sendiri setinggi layar (lihat UnitLiveColumn) */}
      <div className="grid items-start gap-6 lg:grid-cols-[360px_minmax(0,1fr)] 2xl:grid-cols-[400px_minmax(0,1fr)]">
        <UnitLiveColumn
          unitId={unitId}
          canChat={keys.includes('chat')}
          canDispatch={!readOnly && keys.includes('dispatch')}
          canPlayback={keys.includes('playback')}
        />

        {tab === null ? (
          <EmptyState icon={Lock} title={tr('Akun kamu tidak punya akses ke detail unit')} />
        ) : (
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <PeriodRange value={period} onChange={setPeriod} />
              {/* rentang dari tautan lama dihitung dari jam sekarang, jadi beda di server dan browser */}
              {mounted ? (
                <Button asChild variant="outline">
                  <a
                    href={path(`/api/units/${unitId}/export?${new URLSearchParams(periodParams(period))}`)}
                    download
                  >
                    <FileSpreadsheet aria-hidden /> Export Excel
                  </a>
                </Button>
              ) : null}
            </div>

            <Tabs value={tab} onValueChange={setTab} className="gap-4">
              <TabsList variant="line" className="h-10 w-full justify-start border-b border-line">
                {tabs.map((t) => (
                  <TabsTrigger key={t} value={t} className="flex-none px-3 text-ui">
                    {TAB_LABEL[t]}
                  </TabsTrigger>
                ))}
              </TabsList>
              {/* Radix cuma memasang isi tab yang aktif, jadi data tab dimuat saat dibuka saja */}
              {tabs.map((t) => (
                <TabsContent key={t} value={t}>
                  {t === 'kinerja' ? (
                    <TabPerformance unitId={unitId} period={period} />
                  ) : t === 'fuel' ? (
                    <TabFuel unitId={unitId} period={period} />
                  ) : t === 'keselamatan' ? (
                    <TabSafety unitId={unitId} period={period} />
                  ) : t === 'perawatan' ? (
                    <TabMaintenance unitId={unitId} period={period} />
                  ) : (
                    <TabHistory unitId={unitId} period={period} canPlayback={keys.includes('playback')} />
                  )}
                </TabsContent>
              ))}
            </Tabs>
          </div>
        )}
      </div>
    </PageBody>
  )
}
