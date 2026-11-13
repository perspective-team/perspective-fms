'use client'

import type { AccessKey } from '@fms/shared'
import { ChevronLeft, Lock } from 'lucide-react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { PageBody } from '@/components/shell/page-header'
import { EmptyState } from '@/components/states/states'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { tr } from '@/lib/i18n'
import { allowedTabs, PERIOD_LABEL, pickPeriod, pickTab, TAB_LABEL, UNIT_PERIODS } from '@/lib/units'
import { cn } from '@/lib/utils'
import { TabFuel } from './tab-fuel'
import { TabHistory } from './tab-history'
import { TabMaintenance } from './tab-maintenance'
import { TabPerformance } from './tab-performance'
import { TabSafety } from './tab-safety'
import { UnitLiveColumn } from './unit-live-column'

/** Halaman detail unit: kolom kiri live, kanan periode + tab. Tab dan periode disimpan di URL. */
export function UnitDetailView({ unitId, keys }: { unitId: string; keys: AccessKey[] }) {
  const sp = useSearchParams()
  const router = useRouter()
  const tabs = allowedTabs(keys)
  const tab = pickTab(sp.get('tab'), tabs)
  const period = pickPeriod(sp.get('period'))

  const setParam = (key: 'tab' | 'period', value: string) => {
    const p = new URLSearchParams(sp)
    p.set(key, value)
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
          canDispatch={keys.includes('dispatch')}
          canPlayback={keys.includes('playback')}
        />

        {tab === null ? (
          <EmptyState icon={Lock} title={tr('Role ini belum boleh membuka data detail unit')} />
        ) : (
          <div className="flex min-w-0 flex-col gap-4">
            <fieldset className="flex flex-wrap gap-1">
              <legend className="sr-only">{tr('Periode')}</legend>
              {UNIT_PERIODS.map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={period === p}
                  onClick={() => setParam('period', p)}
                  className={cn(
                    'h-9 rounded-control border px-3 text-dense',
                    period === p
                      ? 'border-accent-line/60 bg-surface-3 text-ink'
                      : 'border-line text-ink-2 hover:bg-surface-2',
                  )}
                >
                  {PERIOD_LABEL[p]}
                </button>
              ))}
            </fieldset>

            <Tabs value={tab} onValueChange={(v) => setParam('tab', v)} className="gap-4">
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
