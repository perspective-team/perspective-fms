import { listQuickLogins, quickLoginEnabled } from '@fms/db'
import { demoPassword } from '@fms/shared/master'
import type { Route } from 'next'
import { redirect } from 'next/navigation'
import { FullLogo } from '@/components/brand/logo'
import { LanguageSwitch } from '@/components/shell/language-switch'
import { localized, tr } from '@/lib/i18n'
import { currentLanding } from '@/server/auth/session'
import { core } from '@/server/core-db'
import { applyRequestLocale, pageTitle } from '@/server/i18n'
import { LoginForm } from './login-form'

export const generateMetadata = localized(localized(pageTitle('Masuk')))
export const dynamic = 'force-dynamic'

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  await applyRequestLocale()
  const landing = await currentLanding()
  if (landing) redirect(landing as Route)

  // dinilai server saat login; lebih dari 300 huruf ditolak skema, jadi dibuang supaya login tetap bisa
  const { next } = await searchParams
  const demo = await quickLoginEnabled(core())

  return (
    <main className="relative grid min-h-dvh lg:grid-cols-[1fr_480px]">
      {/* Peta site contoh sebagai latar: terasa produk tambang, bukan template login */}
      <div aria-hidden className="relative hidden overflow-hidden lg:block">
        <img
          src="/map/basemap-dark.webp"
          alt=""
          className="absolute inset-0 size-full object-cover opacity-70"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-transparent to-bg" />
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
          next={typeof next === 'string' && next.length <= 300 ? next : undefined}
          quickUsers={demo ? await listQuickLogins(core()) : []}
          demoPassword={demo ? demoPassword() : null}
        />

        <p className="text-label text-ink-3">
          {tr('Tablet operator dibuka di alamat')}{' '}
          <span className="font-medium text-ink-2">{'/<site>/tablet'}</span>{' '}
          {tr('pada perangkat di unit. Ganti <site> dengan kode site.')}
        </p>
      </div>
    </main>
  )
}
