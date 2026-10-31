import { masterFiles } from '@fms/shared/master'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Wordmark } from '@/components/brand/logo'
import { homeFor, safeNextPath } from '@/lib/nav'
import { roleAccess } from '@/server/auth/access'
import { currentUser } from '@/server/auth/session'
import { env } from '@/server/env'
import { LoginForm } from './login-form'

export const metadata: Metadata = { title: 'Masuk' }
export const dynamic = 'force-dynamic'

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const user = await currentUser()
  if (user) redirect(homeFor(roleAccess(), user.role))

  const sp = await searchParams
  const next =
    typeof sp.next === 'string' && sp.next.startsWith('/') && !sp.next.startsWith('//') ? sp.next : null
  const users = masterFiles.users()
  const demo = env().DEMO_PANEL_ENABLED
  const cfg = await import('@fms/shared/config').then((m) => m.loadSiteConfig())

  return (
    <main className="relative grid min-h-dvh lg:grid-cols-[1fr_480px]">
      {/* Peta site sebagai latar: terasa produk tambang, bukan template login */}
      <div aria-hidden className="relative hidden overflow-hidden lg:block">
        <img
          src="/map/basemap-dark.webp"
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
          <Wordmark />
          <h1 className="text-title font-semibold text-ink">Masuk ke control room</h1>
          <p className="text-ui text-ink-2">
            Monitoring, controlling, dan reporting armada tambang dalam satu layar.
          </p>
        </div>

        <LoginForm
          next={next}
          quickUsers={
            demo ? users.users.map((u) => ({ username: u.username, name: u.name, title: u.title })) : []
          }
          demoPassword={demo ? users.password_demo : null}
        />

        <p className="text-label text-ink-3">
          Tablet operator dibuka di alamat <span className="font-medium text-ink-2">/tablet</span> pada
          perangkat di unit.
        </p>
      </div>
    </main>
  )
}
