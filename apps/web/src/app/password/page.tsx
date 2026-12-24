import { redirect } from 'next/navigation'
import { FullLogo } from '@/components/brand/logo'
import { LanguageSwitch } from '@/components/shell/language-switch'
import { localized, tr } from '@/lib/i18n'
import { currentAccount } from '@/server/auth/session'
import { applyRequestLocale, pageTitle } from '@/server/i18n'
import { PasswordForm } from './password-form'

export const generateMetadata = localized(localized(pageTitle('Ganti password')))
export const dynamic = 'force-dynamic'

/** Ganti password sementara. Di luar `(app)`: akunnya belum boleh membuka site mana pun. */
export default async function PasswordPage() {
  await applyRequestLocale()
  const account = await currentAccount()
  if (!account) redirect('/login')
  if (!account.mustChangePassword) redirect('/')

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="flex w-full max-w-md flex-col gap-8 rounded-control border border-line bg-surface-1 px-6 py-8 sm:px-10">
        <div className="flex flex-col gap-3">
          <FullLogo className="mb-2" />
          <h1 className="text-title font-semibold text-ink">{tr('Ganti password')}</h1>
          <p className="text-ui text-ink-2">
            {tr('Akun {0} memakai password sementara. Buat password sendiri sebelum lanjut.', account.id)}
          </p>
        </div>
        <LanguageSwitch className="self-start" />
        <PasswordForm username={account.id} />
      </div>
    </main>
  )
}
