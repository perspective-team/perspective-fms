import { canAccess, scheduleToWire, siteTimeZone, trimSchedule } from '@fms/domain'
import { loadSiteConfig } from '@fms/shared/config'
import { notFound, redirect } from 'next/navigation'
import { Suspense } from 'react'
import { AlertToaster } from '@/components/alerts/alert-toaster'
import { DemoPanel } from '@/components/demo/demo-panel'
import { TourRunner } from '@/components/demo/tour-runner'
import { AccessWatcher } from '@/components/shell/access-watcher'
import { Rail } from '@/components/shell/rail'
import { ShiftScheduleSync } from '@/components/shell/shift-schedule-sync'
import { SiteTimeZoneSync } from '@/components/shell/site-tz-sync'
import { TopBar } from '@/components/shell/topbar'
import { ConfirmHost } from '@/components/ui/confirm-dialog'
import { LiveConnector } from '@/lib/live/connector'
import { homeFor, menuFor } from '@/lib/nav'
import { getRoleAccess } from '@/server/auth/access'
import { currentAccount, currentUser } from '@/server/auth/session'
import { env } from '@/server/env'
import { siteNow } from '@/server/modules/units/units.controller'
import { syncShiftSchedule } from '@/server/shift-schedule'
import { applyRequestSite } from '@/server/site-context'

export const dynamic = 'force-dynamic'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await applyRequestSite()
  const user = await currentUser()
  if (!user) {
    if (await currentAccount()) notFound()
    redirect('/login')
  }
  const access = await getRoleAccess()
  const items = menuFor(access, user.role)
  // komponen server di luar handle(): jadwal shift disinkronkan di sini (SSR TopBar + halaman)
  const schedule = await syncShiftSchedule()
  const cfg = loadSiteConfig()
  const scheduleWire = scheduleToWire(trimSchedule(schedule, await siteNow()))

  return (
    <div className="flex h-dvh flex-col overflow-hidden print:block print:h-auto print:overflow-visible">
      <SiteTimeZoneSync siteTz={siteTimeZone()} />
      <LiveConnector />
      <Suspense fallback={null}>
        <AccessWatcher
          userId={user.userId}
          menuKeys={items.map((i) => i.key)}
          homeHref={homeFor(access, user.role) ?? '/live'}
        />
      </Suspense>
      <AlertToaster />
      <ConfirmHost />
      {env().DEMO_PANEL_ENABLED ? (
        <>
          <DemoPanel />
          <TourRunner />
        </>
      ) : null}
      <ShiftScheduleSync initial={scheduleWire} />
      <TopBar
        user={{ name: user.name, role: user.role }}
        siteName={cfg.site.name}
        canSetWeather={canAccess(access, user.role, 'dispatch')}
        menuKeys={items.map((i) => i.key)}
      />
      <div className="flex min-h-0 flex-1 print:block">
        <Rail items={items} />
        <main id="main" className="relative min-w-0 flex-1 overflow-y-auto print:overflow-visible">
          {children}
        </main>
      </div>
    </div>
  )
}
