import { masterFiles } from '@fms/shared/master'
import { redirect } from 'next/navigation'
import { FullLogo } from '@/components/brand/logo'
import { LanguageSwitch } from '@/components/shell/language-switch'
import { localized, tr } from '@/lib/i18n'
import { homeFor } from '@/lib/nav'
import { getRoleAccess } from '@/server/auth/access'
import { currentUser } from '@/server/auth/session'
import { env } from '@/server/env'
import { applyRequestLocale, pageTitle } from '@/server/i18n'
import { syncShiftSchedule } from '@/server/shift-schedule'
import { applyRequestSite } from '@/server/site-context'
import { LoginForm } from './login-form'

export const generateMetadata = localized(localized(pageTitle('Masuk')))
export const dynamic = 'force-dynamic'

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  await applyRequestSite()
  await applyRequestLocale()
  const user = await currentUser()
  const home = user ? homeFor(await getRoleAccess(), user.role) : null
  if (home) redirect(home)

  const sp = await searchParams
  const next =
    typeof sp.next === 'string' && sp.next.startsWith('/') && !sp.next.startsWith('//') ? sp.next : null
  // komponen server di luar handle(): jadwal shift disinkronkan di sini, bisa jadi halaman pertama sesudah web start
  await syncShiftSchedule()
  const users = masterFiles.users()
  const demo = env().DEMO_PANEL_ENABLED
  const cfg = await import('@fms/shared/config').then((m) => m.loadSiteConfig())

  return (
    <main className="relative grid min-h-dvh lg:grid-cols-[1fr_480px]">
      {/* Peta site sebagai latar: terasa produk tambang, bukan template login */}
      <div aria-hidden className="relative hidden overflow-hidden lg:block">
        <img
          src="/api/map/site/basemap-dark.webp"
          alt=""
          className="absolute inset-0 size-full object-cover opacity-70"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-transparent to-bg" />
        <div className="absolute bottom-10 left-10 flex max-w-md flex-col gap-2">
          <p className="stretch-condensed text-kpi font-semibold text-ink">{cfg.site.name}</p>
          <p className="text-ui text-ink-2">{cfg.site.region}</p>
        </div>
      </div>

      <div className="flex flex-col justify-center gap-10 border-l border-line bg-surface-1 px-8 py-12 sm:px-12">
        <div className="flex flex-col gap-3">
          <FullLogo className="mb-2" />
          <h1 className="text-title font-semibold text-ink">{tr('Masuk ke control room')}</h1>
          <p className="text-ui text-ink-2">
            {tr('Pantau, kendalikan, dan laporkan armada tambang dalam satu layar.')}
          </p>
        </div>

        <LanguageSwitch className="self-start" />
        <LoginForm
          next={next}
          quickUsers={
            demo
              ? users.users
                  .filter((u) => u.quick_login !== false)
                  .map((u) => ({ username: u.username, name: u.name, title: u.title }))
              : []
          }
          demoPassword={demo ? users.password_demo : null}
        />

        <p className="text-label text-ink-3">
          {tr('Tablet operator dibuka di alamat')} <span className="font-medium text-ink-2">/tablet</span>{' '}
          {tr('pada perangkat di unit.')}
        </p>
      </div>
    </main>
  )
}
