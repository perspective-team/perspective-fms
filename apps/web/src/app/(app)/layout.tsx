import { loadSiteConfig } from '@fms/shared/config'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { AlertToaster } from '@/components/alerts/alert-toaster'
import { DemoPanel } from '@/components/demo/demo-panel'
import { TourRunner } from '@/components/demo/tour-runner'
import { AccessWatcher } from '@/components/shell/access-watcher'
import { Rail } from '@/components/shell/rail'
import { TopBar } from '@/components/shell/topbar'
import { LiveConnector } from '@/lib/live/connector'
import { homeFor, menuFor } from '@/lib/nav'
import { getRoleAccess } from '@/server/auth/access'
import { currentUser } from '@/server/auth/session'
import { env } from '@/server/env'

export const dynamic = 'force-dynamic'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser()
  if (!user) redirect('/login')
  const access = await getRoleAccess()
  const items = menuFor(access, user.role)
  const cfg = loadSiteConfig()

  return (
    <div className="flex h-dvh flex-col overflow-hidden print:block print:h-auto print:overflow-visible">
      <LiveConnector />
      <Suspense fallback={null}>
        <AccessWatcher
          userId={user.userId}
          menuKeys={items.map((i) => i.key)}
          homeHref={homeFor(access, user.role) ?? '/live'}
        />
      </Suspense>
      <AlertToaster />
      {env().DEMO_PANEL_ENABLED ? (
        <>
          <DemoPanel />
          <TourRunner />
        </>
      ) : null}
      <TopBar user={{ name: user.name, role: user.role }} siteName={cfg.site.name} />
      <div className="flex min-h-0 flex-1 print:block">
        <Rail items={items} />
        <main id="main" className="relative min-w-0 flex-1 overflow-y-auto print:overflow-visible">
          {children}
        </main>
      </div>
    </div>
  )
}
