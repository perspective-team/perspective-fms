import { CoreTopBar } from '@/components/shell/core-topbar'
import { CoreRail } from '@/components/shell/rail'
import { ConfirmHost } from '@/components/ui/confirm-dialog'
import { roleLabel } from '@/lib/access-text'
import { accountLinks, currentAccess, pageAccount } from '@/server/auth/session'
import { applyRequestLocale } from '@/server/i18n'

export const dynamic = 'force-dynamic'

/** Halaman lintas site: tanpa data live, menu site, dan jam shift, karena semuanya milik satu site. */
export default async function CoreLayout({ children }: { children: React.ReactNode }) {
  await applyRequestLocale()
  const account = await pageAccount()
  const { sites } = await currentAccess()
  const links = accountLinks(account, sites)
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <ConfirmHost />
      <CoreTopBar
        name={account.fullName}
        detail={account.globalRole ? roleLabel(account.globalRole) : account.id}
        links={links}
      />
      <div className="flex min-h-0 flex-1">
        <CoreRail links={links} />
        <main id="main" className="min-w-0 flex-1 overflow-y-auto">
          {children}
        </main>
      </div>
    </div>
  )
}
