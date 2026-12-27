'use client'

import { useBrand } from '@/components/brand/brand-context'
import { Wordmark } from '@/components/brand/logo'
import { AccountMenu } from '@/components/shell/account-menu'
import { LanguageSwitch } from '@/components/shell/language-switch'
import { ThemeSwitch } from '@/components/shell/theme-switch'
import { tr } from '@/lib/i18n'
import type { AccountLinks } from '@/server/auth/session'

/** Bar atas halaman lintas site. */
export function CoreTopBar(props: { name: string; detail: string; links: AccountLinks }) {
  const brand = useBrand()
  return (
    <header className="flex h-[52px] shrink-0 items-center gap-4 border-b border-line bg-surface-1 pr-3 pl-4">
      {/* muat ulang penuh: server memilih site yang dibuka */}
      <a href="/" className="shrink-0 rounded-control" aria-label={tr('{0}, ke halaman utama', brand.name)}>
        <Wordmark />
      </a>
      <div className="ml-auto flex items-center gap-1">
        <ThemeSwitch />
        <LanguageSwitch />
        <AccountMenu {...props} />
      </div>
    </header>
  )
}
