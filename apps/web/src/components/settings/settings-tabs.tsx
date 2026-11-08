'use client'

import type { AccessKey } from '@fms/shared'
import type { Route } from 'next'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'

type TabId = 'rules' | 'targets' | 'shifts' | 'access'

/**
 * Tab menu Pengaturan: Aturan alert & Target produksi (/settings, /settings?tab=targets), Jam shift (/shifts),
 * Hak akses (/access). Tiap tab = link, jadi URL lama tetap jalan dan tab bisa dibagikan. Tampil sesuai hak akses.
 */
const TABS: { id: TabId; key: AccessKey; href: Route }[] = [
  { id: 'rules', key: 'settings', href: '/settings' },
  { id: 'targets', key: 'settings', href: '/settings?tab=targets' as Route },
  { id: 'shifts', key: 'shifts', href: '/shifts' },
  { id: 'access', key: 'access', href: '/access' },
]

/** Tab yang aktif di /settings: `?tab=targets` atau default aturan alert. */
export function useSettingsTab(): 'rules' | 'targets' {
  return useSearchParams().get('tab') === 'targets' ? 'targets' : 'rules'
}

export function SettingsTabs({ keys }: { keys: AccessKey[] }) {
  const pathname = usePathname()
  const settingsTab = useSettingsTab()
  const label: Record<TabId, string> = {
    rules: tr('Aturan alert'),
    targets: tr('Target produksi'),
    shifts: tr('Jam shift'),
    access: tr('Hak akses'),
  }
  const current: TabId | null =
    pathname === '/settings'
      ? settingsTab
      : pathname === '/shifts'
        ? 'shifts'
        : pathname === '/access'
          ? 'access'
          : null
  const list = TABS.filter((t) => keys.includes(t.key))
  return (
    <nav aria-label={tr('Bagian pengaturan')} className="flex flex-wrap gap-1">
      {list.map((t) => (
        <Link
          key={t.id}
          href={t.href}
          aria-current={t.id === current ? 'page' : undefined}
          scroll={false}
          className={cn(
            'flex h-8 items-center rounded-control border px-3 text-dense',
            t.id === current
              ? 'border-accent/60 bg-surface-3 text-ink'
              : 'border-line text-ink-2 hover:bg-surface-2',
          )}
        >
          {label[t.id]}
        </Link>
      ))}
    </nav>
  )
}
