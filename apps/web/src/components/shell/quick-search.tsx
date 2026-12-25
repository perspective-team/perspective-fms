'use client'

import type { AccessKey } from '@fms/shared'
import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import type { Route } from 'next'
import { useEffect, useId, useMemo, useState } from 'react'
import { GF_TYPE_LABEL, type GfProps } from '@/components/geofences/labels'
import type { OperatorCardData } from '@/components/operators/operator-dialog'
import { Skeleton } from '@/components/states/states'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { MENU, menuKeyOf } from '@/lib/nav'
import { useFleets, useGeofences, useUnitsMaster } from '@/lib/queries'
import { type QuickGroup, type QuickItem, search } from '@/lib/quick-search'
import { useSiteRouter } from '@/lib/site-router'
import { CLASS_LABEL } from '@/lib/status'
import { cn } from '@/lib/utils'

const GROUP_LABEL: Record<QuickGroup, string> = localized({
  menu: 'Menu',
  unit: 'Unit',
  operator: 'Operator',
  fleet: 'Fleet',
  area: 'Area',
})

/**
 * Cari cepat control room: tombol "Cari" di header atau Ctrl/Cmd K di mana saja.
 * Grup hasil cuma untuk menu yang boleh dibuka role ini (`menuKeys` = menu rail).
 */
export function QuickSearch({ menuKeys }: { menuKeys: AccessKey[] }) {
  const [open, setOpen] = useState(false)
  const [mac, setMac] = useState(false)
  useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.userAgent))
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const hint = mac ? '⌘K' : 'Ctrl K'

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-keyshortcuts="Control+K Meta+K"
        className="flex h-8 items-center gap-2 rounded-control border border-line bg-surface-2 pr-1.5 pl-2.5 text-dense text-ink-2 hover:bg-surface-3 hover:text-ink 2xl:w-80"
      >
        <Search className="size-4 shrink-0" aria-hidden />
        {/* layar lebar: teks lengkap supaya user tahu apa saja yang bisa dicari */}
        <span className="2xl:hidden">{tr('Cari')}</span>
        <span className="hidden truncate 2xl:inline">{tr('Cari menu, unit, operator, fleet, area')}</span>
        <kbd className="ml-auto hidden rounded-sign border border-line px-1 font-sans text-label text-ink-3 md:inline">
          {hint}
        </kbd>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          showCloseButton={false}
          className="top-[15%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl"
        >
          <DialogTitle className="sr-only">{tr('Cari cepat')}</DialogTitle>
          <DialogDescription className="sr-only">
            {tr('Cari menu, unit, operator, fleet, atau area. Panah atas/bawah memilih, Enter membuka.')}
          </DialogDescription>
          <QuickSearchBody menuKeys={menuKeys} onDone={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  )
}

/** Isi dialog: dipasang tiap dialog dibuka (kotak cari mulai kosong, data dimuat saat dibutuhkan). */
function QuickSearchBody({ menuKeys, onDone }: { menuKeys: AccessKey[]; onDone: () => void }) {
  const router = useSiteRouter()
  const listId = useId()
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const has = (k: AccessKey) => menuKeys.includes(k)
  const areaHref = has('geofences') ? '/site' : has('site_editor') ? '/site/editor' : null

  const units = useUnitsMaster(has('units'))
  // kunci sama dengan halaman Operator: cache dipakai bersama; API ini tidak mengirim sim_profile
  const operators = useQuery({
    queryKey: ['operators-page'],
    queryFn: () => api<OperatorCardData[]>('/api/operators'),
    enabled: has('operators'),
  })
  const fleets = useFleets(has('dispatch'))
  const geofences = useGeofences(areaHref !== null)
  const queries = [units, operators, fleets, geofences]
  const loading = queries.some((x) => x.isLoading)
  const failed = queries.some((x) => x.isError)

  const items = useMemo<QuickItem[]>(() => {
    const out: QuickItem[] = MENU.filter(
      (m) => menuKeys.includes(m.key) && menuKeyOf(m.key, menuKeys) === m.key,
    ).map((m) => ({
      id: `menu-${m.key}`,
      group: 'menu',
      title: m.label,
      subtitle: m.description,
      href: m.href,
      keywords: [m.short],
    }))
    for (const u of units.data ?? [])
      out.push({
        id: `unit-${u.id}`,
        group: 'unit',
        title: u.id,
        subtitle: `${CLASS_LABEL[u.cls] ?? u.cls}, ${u.brand} ${u.model}`,
        href: `/units/${encodeURIComponent(u.id)}`,
        keywords: [CLASS_LABEL[u.cls], u.brand, u.model],
      })
    for (const o of operators.data ?? [])
      out.push({
        id: `operator-${o.id}`,
        group: 'operator',
        title: o.name,
        subtitle: [o.employeeNo ? `${tr('NIK')} ${o.employeeNo}` : null, tr('Crew {0}', o.crew), o.units]
          .filter(Boolean)
          .join(', '),
        href: `/operators?q=${encodeURIComponent(o.id)}`,
        keywords: [o.id, o.employeeNo, `crew ${o.crew}`, o.units],
      })
    for (const f of fleets.data ?? [])
      out.push({
        id: `fleet-${f.id}`,
        group: 'fleet',
        title: f.name,
        subtitle: [f.materialName, f.isActive ? null : tr('Nonaktif')].filter(Boolean).join(', '),
        href: `/dispatch?tab=setting&q=${encodeURIComponent(f.name)}`,
        keywords: [f.id, f.loadGeofenceId, f.materialName, f.dumpName],
      })
    if (areaHref)
      for (const g of geofences.data?.features ?? []) {
        const p = g.properties as GfProps
        out.push({
          id: `area-${p.id}`,
          group: 'area',
          title: p.name,
          subtitle: [GF_TYPE_LABEL[p.type] ?? p.type, p.isActive ? null : tr('Nonaktif')]
            .filter(Boolean)
            .join(', '),
          href: `${areaHref}?zone=${encodeURIComponent(p.id)}`,
          keywords: [GF_TYPE_LABEL[p.type], p.loaderUnitId],
        })
      }
    return out
  }, [menuKeys, units.data, operators.data, fleets.data, geofences.data, areaHref])

  const results = useMemo(() => search(q, items), [q, items])
  const flat = useMemo(() => results.flatMap((g) => g.items), [results])
  const current = flat[Math.min(active, flat.length - 1)]

  useEffect(() => {
    if (current) document.getElementById(optionId(listId, current))?.scrollIntoView({ block: 'nearest' })
  }, [current, listId])

  const go = (item: QuickItem) => {
    onDone()
    router.push(item.href as Route)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (flat.length === 0) return
      const i = Math.min(active, flat.length - 1) + (e.key === 'ArrowDown' ? 1 : -1)
      setActive((i + flat.length) % flat.length)
    } else if (e.key === 'Enter' && current) {
      e.preventDefault()
      go(current)
    }
  }

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-2 border-b border-line px-3">
        <Search className="size-4 shrink-0 text-ink-3" aria-hidden />
        <input
          // biome-ignore lint/a11y/noAutofocus: dialog cari cepat dibuka untuk langsung mengetik
          autoFocus
          role="combobox"
          aria-expanded={flat.length > 0}
          aria-controls={listId}
          aria-activedescendant={current ? optionId(listId, current) : undefined}
          aria-autocomplete="list"
          aria-label={tr('Cari cepat')}
          placeholder={tr('Cari menu, unit, operator, fleet, area')}
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setActive(0)
          }}
          onKeyDown={onKeyDown}
          className="h-12 min-w-0 flex-1 bg-transparent text-ui text-ink outline-none placeholder:text-ink-3"
        />
        <kbd className="rounded-sign border border-line px-1 font-sans text-label text-ink-3">Esc</kbd>
      </div>
      <div
        id={listId}
        role="listbox"
        aria-label={tr('Hasil pencarian')}
        className="max-h-[60vh] overflow-y-auto p-2"
      >
        {results.map((g) => (
          // biome-ignore lint/a11y/useSemanticElements: grup opsi di dalam listbox ARIA, bukan form (fieldset salah)
          <div key={g.group} role="group" aria-label={GROUP_LABEL[g.group]} className="pb-1">
            <p aria-hidden className="px-2 pt-2 pb-1 text-label text-ink-3">
              {GROUP_LABEL[g.group]}
            </p>
            {g.items.map((item) => {
              const isActive = item === current
              return (
                // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard lewat combobox (aria-activedescendant)
                <div
                  key={item.id}
                  id={optionId(listId, item)}
                  role="option"
                  tabIndex={-1}
                  aria-selected={isActive}
                  onMouseMove={() => setActive(flat.indexOf(item))}
                  onClick={() => go(item)}
                  className={cn(
                    'flex cursor-pointer flex-col rounded-control px-2 py-1.5',
                    isActive ? 'bg-surface-3 text-ink' : 'text-ink-2',
                  )}
                >
                  <span className="truncate text-dense font-medium text-ink">{item.title}</span>
                  {item.subtitle ? (
                    <span className="truncate text-label text-ink-2">{item.subtitle}</span>
                  ) : null}
                </div>
              )
            })}
          </div>
        ))}
        {loading ? (
          <div role="status" aria-label={tr('Memuat data')} className="flex flex-col gap-2 p-2">
            <Skeleton className="h-9" />
            <Skeleton className="h-9" />
          </div>
        ) : flat.length === 0 ? (
          <p className="px-2 py-6 text-center text-dense text-ink-2">{tr('Tidak ada hasil')}</p>
        ) : null}
        {failed ? (
          <p className="px-2 py-2 text-label text-ink-2">
            {tr('Sebagian data gagal dimuat. Tutup lalu buka lagi untuk mencoba ulang.')}
          </p>
        ) : null}
      </div>
    </div>
  )
}

function optionId(listId: string, item: QuickItem) {
  return `${listId}-${item.id}`
}
