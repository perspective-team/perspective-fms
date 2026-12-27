'use client'

import {
  ACCESS_GROUPS,
  type AccessData,
  type AccessKey,
  type AccessRoleData,
  accessLockedFor,
  type RoleId,
} from '@fms/shared'
import { CheckIcon, CircleAlert, Lock } from 'lucide-react'
import { Checkbox as CheckboxPrimitive } from 'radix-ui'
import { MENU_ICONS } from '@/components/shell/menu-icons'
import { Button } from '@/components/ui/button'
import { SearchSelect } from '@/components/ui/search-select'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { keyLabel, lockedRoles, roleLabel } from '@/lib/access-text'
import { tr } from '@/lib/i18n'
import { GROUP_LABEL, PAGE_KEYS } from '@/lib/nav'
import { cn } from '@/lib/utils'
import { type Draft, effectiveRole } from './draft'

const STICKY_COL = 'sticky left-0 z-10 bg-surface-1'

/** Tabel role x menu. Baris = menu per grup rail, kolom = role. */
export function AccessTable({
  data,
  draft,
  changed,
  issues,
  readOnly,
  rolesLocked,
  onToggle,
  onHome,
  onEditRole,
  onRemoveRole,
}: {
  data: AccessData
  draft: Draft
  changed: Set<string>
  /** pesan masalah per role (validasi klien) */
  issues: Partial<Record<RoleId, string>>
  readOnly: boolean
  /** ada perubahan menu yang belum disimpan: ubah atau hapus role sekarang membuat simpannya bentrok */
  rolesLocked: boolean
  onToggle: (role: RoleId, key: AccessKey) => void
  onHome: (role: RoleId, key: AccessKey) => void
  onEditRole: (role: AccessRoleData) => void
  onRemoveRole: (role: AccessRoleData) => void
}) {
  const roles = data.roles
  const groups = ACCESS_GROUPS.map((g) => ({ g, items: data.catalog.filter((c) => c.group === g) })).filter(
    (x) => x.items.length > 0,
  )

  return (
    <table className="w-full min-w-max border-separate border-spacing-0 text-dense">
      <thead className="sticky top-0 z-20">
        <tr>
          <th
            scope="col"
            rowSpan={2}
            className={cn(
              STICKY_COL,
              'z-30 w-[272px] min-w-[272px] border-r border-b border-line px-4 py-3 text-left align-bottom text-label font-medium text-ink-2',
            )}
          >
            {tr('Menu')}
          </th>
          {roles.map((r) => {
            const issue = issues[r.id]
            return (
              <th
                key={r.id}
                scope="col"
                className="w-[128px] min-w-[128px] border-b border-line-subtle bg-surface-1 px-3 pt-3 pb-2 text-left align-top font-normal"
              >
                <div className="flex flex-col gap-0.5">
                  <span className="max-w-[160px] text-ui font-semibold break-words whitespace-normal text-ink">
                    {roleLabel(r.id, r.name)}
                  </span>
                  {r.isBuiltin ? null : (
                    <span className="text-label text-ink-2">{tr('Dasar: {0}', roleLabel(r.baseRole))}</span>
                  )}
                  <span className="tabular-nums text-label text-ink-3">
                    {tr('{0} pengguna', r.userCount)}
                  </span>
                  {r.isBuiltin || readOnly ? null : (
                    <span className="-ml-2 flex">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2"
                        disabled={rolesLocked}
                        aria-label={tr('Ubah role {0}', r.name)}
                        onClick={() => onEditRole(r)}
                      >
                        {tr('Ubah')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2 text-st-breakdown"
                        disabled={rolesLocked}
                        aria-label={tr('Hapus role {0}', r.name)}
                        onClick={() => onRemoveRole(r)}
                      >
                        {tr('Hapus')}
                      </Button>
                    </span>
                  )}
                  {r.fullAccess ? (
                    <span className="flex items-start gap-1 text-label text-ink-2">
                      <Lock className="mt-0.5 size-3 shrink-0" aria-hidden />
                      <span className="max-w-[112px] whitespace-normal">
                        {tr('Developer selalu punya semua akses')}
                      </span>
                    </span>
                  ) : null}
                  {issue ? (
                    <span
                      id={`access-issue-${r.id}`}
                      className="flex items-start gap-1 text-label font-medium text-st-breakdown"
                    >
                      <CircleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
                      <span className="max-w-[112px] whitespace-normal">{issue}</span>
                    </span>
                  ) : null}
                </div>
              </th>
            )
          })}
        </tr>
        <tr>
          {roles.map((r) => (
            <HomeCell
              key={r.id}
              data={data}
              draft={draft}
              role={r.id}
              roleName={roleLabel(r.id, r.name)}
              changed={changed.has(`${r.id}:home`)}
              readOnly={readOnly}
              onHome={onHome}
            />
          ))}
        </tr>
      </thead>
      <tbody>
        {groups.map(({ g, items }) => (
          <GroupRows key={g} label={GROUP_LABEL[g]} span={roles.length}>
            {items.map((c) => {
              const Icon = MENU_ICONS[c.key]
              const label = keyLabel(c.key)
              return (
                <tr key={c.key} className="group/row">
                  <th
                    scope="row"
                    className={cn(
                      STICKY_COL,
                      'border-r border-b border-line border-b-line-subtle px-4 py-2 text-left align-middle font-normal group-hover/row:bg-surface-2',
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <Icon className="mt-0.5 size-4 shrink-0 text-ink-2" aria-hidden />
                      <div className="flex min-w-0 flex-col">
                        <span className="text-ui font-medium text-ink">{label}</span>
                        <span className="text-label text-ink-3">{tr(c.description)}</span>
                      </div>
                    </div>
                  </th>
                  {roles.map((r) => (
                    <AccessCell
                      key={r.id}
                      data={data}
                      draft={draft}
                      role={r.id}
                      roleName={roleLabel(r.id, r.name)}
                      accessKey={c.key}
                      label={label}
                      changed={changed.has(`${r.id}:${c.key}`)}
                      describedBy={issues[r.id] ? `access-issue-${r.id}` : undefined}
                      readOnly={readOnly}
                      onToggle={onToggle}
                    />
                  ))}
                </tr>
              )
            })}
          </GroupRows>
        ))}
      </tbody>
    </table>
  )
}

function GroupRows({ label, span, children }: { label: string; span: number; children: React.ReactNode }) {
  return (
    <>
      <tr>
        <th
          scope="rowgroup"
          className={cn(
            STICKY_COL,
            'border-r border-b border-line bg-surface-2 px-4 pt-3 pb-1.5 text-left text-label font-semibold text-ink-2',
          )}
        >
          {label}
        </th>
        <td colSpan={span} className="border-b border-line bg-surface-2" />
      </tr>
      {children}
    </>
  )
}

/** `id` dirujuk `aria-describedby` kontrolnya, supaya pembaca layar menyebut "diubah" saat fokus. */
function ChangedMark({ id }: { id: string }) {
  return (
    <>
      <span aria-hidden className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-accent" />
      <span id={id} className="sr-only">
        {tr('diubah')}
      </span>
    </>
  )
}

function AccessCell({
  data,
  draft,
  role,
  roleName,
  accessKey,
  label,
  changed,
  describedBy,
  readOnly,
  onToggle,
}: {
  data: AccessData
  draft: Draft
  role: RoleId
  roleName: string
  accessKey: AccessKey
  label: string
  changed: boolean
  describedBy?: string
  readOnly: boolean
  onToggle: (role: RoleId, key: AccessKey) => void
}) {
  const eff = effectiveRole(data, draft, role)
  const name = tr('{0} untuk {1}', label, roleName)
  const lockedReason = eff.fullAccess
    ? tr('Developer selalu punya semua akses')
    : accessLockedFor(accessKey, role)
      ? tr('Khusus {0}, tidak bisa diberikan ke role lain', lockedRoles(accessKey))
      : null
  const checked = eff.fullAccess || eff.keys.includes(accessKey)
  const changedId = `access-changed-${role}-${accessKey}`
  const described = [changed ? changedId : null, describedBy].filter(Boolean).join(' ') || undefined

  return (
    <td
      data-changed={changed ? 'true' : undefined}
      className={cn(
        'relative border-b border-line-subtle px-3 py-1 align-middle group-hover/row:bg-surface-2',
        changed && 'bg-accent/10 group-hover/row:bg-accent/15',
      )}
    >
      {lockedReason ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-disabled="true"
              data-locked="true"
              aria-label={`${name}: ${checked ? tr('diizinkan') : tr('tidak diizinkan')}. ${lockedReason}`}
              className="inline-flex h-8 cursor-not-allowed items-center gap-1.5 rounded-control px-1.5 text-ink-3 outline-none focus-visible:ring-2 focus-visible:ring-accent-line"
            >
              <span
                aria-hidden
                className="grid size-5 place-items-center rounded-[4px] border border-dashed border-line bg-surface-3 text-ink-2"
              >
                {checked ? <CheckIcon className="size-3.5" /> : null}
              </span>
              <Lock className="size-3.5" aria-hidden />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">{lockedReason}</TooltipContent>
        </Tooltip>
      ) : (
        <CheckboxPrimitive.Root
          checked={checked}
          disabled={readOnly}
          onCheckedChange={() => onToggle(role, accessKey)}
          aria-label={name}
          aria-describedby={described}
          className="group/cb grid size-8 place-items-center rounded-control outline-none enabled:hover:bg-surface-3 focus-visible:ring-2 focus-visible:ring-accent-line disabled:cursor-not-allowed disabled:opacity-50"
        >
          <span
            aria-hidden
            className="grid size-5 place-items-center rounded-[4px] border-[1.5px] border-ink-3 bg-surface-1 text-accent-ink transition-colors group-hover/cb:border-ink-2 group-data-[state=checked]/cb:border-accent-line group-data-[state=checked]/cb:bg-accent"
          >
            <CheckboxPrimitive.Indicator>
              <CheckIcon className="size-3.5" strokeWidth={3} />
            </CheckboxPrimitive.Indicator>
          </span>
        </CheckboxPrimitive.Root>
      )}
      {changed ? <ChangedMark id={changedId} /> : null}
    </td>
  )
}

function HomeCell({
  data,
  draft,
  role,
  roleName,
  changed,
  readOnly,
  onHome,
}: {
  data: AccessData
  draft: Draft
  role: RoleId
  roleName: string
  changed: boolean
  readOnly: boolean
  onHome: (role: RoleId, key: AccessKey) => void
}) {
  const eff = effectiveRole(data, draft, role)
  const options = eff.fullAccess ? [] : eff.keys.filter((k) => PAGE_KEYS.includes(k))
  const name = tr('Halaman awal {0}', roleName)

  return (
    <th
      scope="col"
      data-changed={changed ? 'true' : undefined}
      className={cn('relative border-b border-line bg-surface-1 px-3 pb-3 text-left align-top font-normal')}
    >
      {/* kepala lengket harus buram: tint aksen ditumpuk di atas surface, bukan menggantikannya */}
      {changed ? <span aria-hidden className="pointer-events-none absolute inset-0 bg-accent/10" /> : null}
      <span className="relative mb-1 block text-label text-ink-3">{tr('Halaman awal')}</span>
      {eff.fullAccess ? (
        <span className="relative flex h-8 items-center gap-1.5 text-dense text-ink-2">
          <Lock className="size-3.5 text-ink-3" aria-hidden />
          <span className="sr-only">{name}:</span>
          {keyLabel(eff.homeKey)}
        </span>
      ) : (
        <div className="relative flex flex-col items-start gap-1">
          <SearchSelect
            aria-label={name}
            className="h-8 text-dense"
            disabled={readOnly}
            value={eff.homeKey}
            onChange={(v) => onHome(role, v)}
            options={(options.includes(eff.homeKey) ? options : [eff.homeKey, ...options]).map((k) => ({
              value: k,
              label: keyLabel(k),
            }))}
          />
          {eff.homeAuto ? (
            <span className="rounded-sign border border-line px-1.5 py-px text-label text-ink-2">
              {tr('otomatis')}
            </span>
          ) : null}
        </div>
      )}
      {changed ? <ChangedMark id={`access-changed-${role}-home`} /> : null}
    </th>
  )
}
