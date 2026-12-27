'use client'

import type { AccessKey } from '@fms/shared'
import type { Route } from 'next'
import { useSearchParams } from 'next/navigation'
import { SiteLink as Link } from '@/components/site-link'
import { tr } from '@/lib/i18n'
import { useReadOnly } from '@/lib/read-only'
import { useSitePathname } from '@/lib/site-router'
import { cn } from '@/lib/utils'

type SettingsTab = 'rules' | 'targets' | 'plan' | 'general' | 'demo'
type TabId = SettingsTab | 'shifts' | 'access' | 'activity'

/**
 * Tab menu Pengaturan: Aturan alert, Target produksi, Plan bulanan (hauling), Umum (zona waktu), Demo (/settings?tab=...), Jam shift
 * (/shifts), Hak akses (/access), Log aktivitas (/activity, cuma developer). Tiap tab = link, jadi URL lama tetap
 * jalan dan tab bisa dibagikan. Tampil sesuai hak akses. Demo cuma kalau DEMO_PANEL_ENABLED dan role boleh menjalankan demo (hak akses Dispatch, sama dengan
 * /api/demo/*).
 */
const TABS: { id: TabId; keys: AccessKey[]; href: Route }[] = [
  { id: 'rules', keys: ['settings'], href: '/settings' },
  { id: 'targets', keys: ['settings'], href: '/settings?tab=targets' as Route },
  { id: 'plan', keys: ['settings'], href: '/settings?tab=plan' as Route },
  { id: 'general', keys: ['settings'], href: '/settings?tab=general' as Route },
  { id: 'shifts', keys: ['shifts'], href: '/shifts' },
  { id: 'access', keys: ['access'], href: '/access' },
  { id: 'activity', keys: ['activity'], href: '/activity' },
  { id: 'demo', keys: ['settings', 'dispatch'], href: '/settings?tab=demo' as Route },
]

const SETTINGS_TABS: readonly string[] = ['targets', 'plan', 'general', 'demo']

/** Tab yang aktif di /settings: `?tab=targets|plan|general|demo` atau default aturan alert. */
export function useSettingsTab(): SettingsTab {
  const t = useSearchParams().get('tab') ?? ''
  return SETTINGS_TABS.includes(t) ? (t as SettingsTab) : 'rules'
}

export function SettingsTabs({ keys, demo }: { keys: AccessKey[]; demo: boolean }) {
  const pathname = useSitePathname()
  const readOnly = useReadOnly()
  const settingsTab = useSettingsTab()
  const label: Record<TabId, string> = {
    rules: tr('Aturan alert'),
    targets: tr('Target produksi'),
    plan: tr('Plan bulanan'),
    general: tr('Umum'),
    shifts: tr('Jam shift'),
    access: tr('Hak akses'),
    activity: tr('Log aktivitas'),
    demo: 'Demo',
  }
  const current: TabId | null =
    pathname === '/settings'
      ? settingsTab
      : pathname === '/shifts'
        ? 'shifts'
        : pathname === '/activity'
          ? 'activity'
          : pathname === '/access'
            ? 'access'
            : null
  const list = TABS.filter(
    (t) => t.keys.every((k) => keys.includes(k)) && (t.id !== 'demo' || (demo && !readOnly)),
  )
  return (
    <nav aria-label={tr('Bagian pengaturan')} className="flex w-full flex-wrap gap-1">
      {list.map((t) => (
        <Link
          key={t.id}
          href={t.href}
          aria-current={t.id === current ? 'page' : undefined}
          scroll={false}
          className={cn(
            'flex h-9 flex-1 items-center justify-center rounded-control border px-3 text-dense whitespace-nowrap',
            t.id === current
              ? 'border-accent-line/60 bg-surface-3 text-ink'
              : 'border-line text-ink-2 hover:bg-surface-2',
          )}
        >
          {label[t.id]}
        </Link>
      ))}
    </nav>
  )
}
