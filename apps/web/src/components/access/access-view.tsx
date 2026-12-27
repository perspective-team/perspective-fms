'use client'

import { fmtDateTime, validateAccessSave } from '@fms/domain'
import type { AccessData, AccessKey, AccessRoleData, RoleId } from '@fms/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, History, Plus, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { confirm } from '@/components/ui/confirm-dialog'
import { issueText, manageRolesNotice } from '@/lib/access-text'
import { ApiError, api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { PAGE_KEYS } from '@/lib/nav'
import { failed } from '@/lib/query-client'
import { useUnsavedGuard } from '@/lib/use-unsaved-guard'
import { DiscardDialog, HistorySheet, SaveDialog } from './access-dialogs'
import { AccessTable } from './access-table'
import {
  changedCells,
  type Draft,
  draftChanges,
  draftPayload,
  EMPTY_DRAFT,
  mapFromData,
  pruneDraft,
  setHome,
  toggleKey,
} from './draft'
import { RoleDialog } from './role-dialog'

export function AccessView({ nav }: { nav?: React.ReactNode }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['access'], queryFn: () => api<AccessData>('/api/access') })
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [conflict, setConflict] = useState<string | null>(null)

  // dialog role: 'new' = tambah, isi = ubah
  const [roleDialog, setRoleDialog] = useState<AccessRoleData | 'new' | null>(null)

  const d = q.data
  const canEdit = d?.canEdit ?? false
  // Data dimuat ulang (SSE/refetch): draft yang kini sama dengan server dibuang beserta versi dasarnya.
  useEffect(() => {
    if (d) setDraft((cur) => pruneDraft(d, cur))
  }, [d])
  const changed = useMemo(() => (d ? changedCells(d, draft) : new Set<string>()), [d, draft])
  const count = changed.size
  const dirty = count > 0

  const issues = useMemo(() => {
    if (!d || !dirty) return []
    const res = validateAccessSave(mapFromData(d), draftPayload(d, draft).roles, PAGE_KEYS)
    return res.ok ? [] : res.issues
  }, [d, draft, dirty])
  const issueByRole = useMemo(() => {
    const out: Partial<Record<RoleId, string>> = {}
    for (const i of issues) out[i.roleId] ??= issueText(i, d?.roles.find((r) => r.id === i.roleId)?.name)
    return out
  }, [d, issues])

  const discard = useCallback(() => {
    setDraft(EMPTY_DRAFT)
    setConflict(null)
  }, [])
  const guard = useUnsavedGuard(dirty, discard)

  const save = useMutation({
    mutationFn: (p: ReturnType<typeof draftPayload>) =>
      api<AccessData>('/api/access', { method: 'PUT', json: p }),
    onSuccess: (next) => {
      qc.setQueryData(['access'], next)
      setDraft(EMPTY_DRAFT)
      setConfirmOpen(false)
      setConflict(null)
      void qc.invalidateQueries({ queryKey: ['access-history'] })
      toast.success(tr('Hak akses disimpan dan langsung berlaku'))
    },
    onError: (e) => {
      setConfirmOpen(false)
      if (e instanceof ApiError && e.code === 'ACCESS_STALE') setConflict(e.message)
      else toast.error(e instanceof ApiError ? e.message : tr('Hak akses belum tersimpan. Coba lagi.'))
    },
  })

  const applied = (next: AccessData) => {
    qc.setQueryData(['access'], next)
    void qc.invalidateQueries({ queryKey: ['access-history'] })
  }
  const remove = useMutation({
    mutationFn: (r: AccessRoleData) => api<AccessData>(`/api/access/roles/${r.id}`, { method: 'DELETE' }),
    onSuccess: (next, r) => {
      applied(next)
      toast.success(tr('Role {0} dihapus', r.name))
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : tr('Role belum terhapus. Coba lagi.')),
  })
  const removeRole = (r: AccessRoleData) =>
    void confirm({
      title: tr('Hapus role {0}?', r.name),
      message: tr('Role ini hilang dari semua site dan tidak bisa dikembalikan.'),
      confirmLabel: tr('Hapus role'),
      destructive: true,
      onConfirm: () => remove.mutateAsync(r),
    })

  const reload = () => {
    discard()
    void q.refetch()
  }

  return (
    <PageBody className="h-full min-h-0 gap-4">
      <PageHeader
        title={tr('Hak akses')}
        description={
          canEdit
            ? tr(
                'Atur menu yang boleh dibuka tiap role. Perubahan langsung berlaku untuk semua pengguna yang sedang masuk.',
              )
            : undefined
        }
        actions={
          canEdit ? (
            <>
              {dirty ? (
                <span id="add-role-hint" className="text-dense text-ink-2">
                  {tr('Simpan atau batalkan perubahan dulu.')}
                </span>
              ) : null}
              <Button
                size="sm"
                disabled={dirty}
                aria-describedby={dirty ? 'add-role-hint' : undefined}
                onClick={() => setRoleDialog('new')}
              >
                <Plus />
                {tr('Tambah role')}
              </Button>
            </>
          ) : undefined
        }
      />
      {nav}
      {q.isPending ? (
        <LoadingRows rows={10} />
      ) : failed(q) ? (
        <ErrorState message={q.error.message} onRetry={() => q.refetch()} />
      ) : d ? (
        <>
          {conflict ? (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 rounded-control border border-st-delay/50 bg-st-delay/10 px-4 py-3"
            >
              <CircleAlert className="size-5 shrink-0 text-st-delay" aria-hidden />
              <p className="min-w-0 flex-1 text-ui text-ink">{conflict}</p>
              <Button variant="secondary" size="sm" onClick={reload}>
                <RotateCcw />
                {tr('Muat ulang')}
              </Button>
            </div>
          ) : null}
          {d.canEdit ? null : <p className="text-ui text-ink-2">{manageRolesNotice()}</p>}
          <div
            data-testid="access-table"
            className="min-h-0 flex-1 overflow-auto rounded-control border border-line bg-surface-1"
          >
            <AccessTable
              data={d}
              draft={draft}
              changed={changed}
              issues={issueByRole}
              readOnly={!canEdit}
              rolesLocked={dirty}
              onEditRole={setRoleDialog}
              onRemoveRole={removeRole}
              onToggle={(role: RoleId, key: AccessKey) => setDraft((cur) => toggleKey(d, cur, role, key))}
              onHome={(role: RoleId, key: AccessKey) => setDraft((cur) => setHome(d, cur, role, key))}
            />
          </div>
          <div className="-mt-1 flex flex-wrap items-center justify-between gap-2">
            <p className="text-label text-ink-3">
              {d.updatedAt
                ? tr(
                    'Terakhir diubah {0} oleh {1}',
                    fmtDateTime(d.updatedAt),
                    d.updatedBy ?? tr('pengguna lain'),
                  )
                : tr('Masih pengaturan bawaan, belum pernah diubah.')}
            </p>
            <Button variant="ghost" size="sm" onClick={() => setHistoryOpen(true)}>
              <History />
              {tr('Riwayat')}
            </Button>
          </div>
          {dirty ? (
            <div className="flex flex-wrap items-center gap-3 rounded-control border border-line bg-surface-2 px-4 py-2.5">
              <span aria-hidden className="size-2 shrink-0 rounded-full bg-accent" />
              <p className="tabular-nums text-ui font-medium text-ink" aria-live="polite">
                {tr('{0} perubahan belum disimpan', count)}
              </p>
              {issues[0] ? (
                <p className="flex min-w-0 items-center gap-1.5 text-dense text-st-breakdown">
                  <CircleAlert className="size-4 shrink-0" aria-hidden />
                  {issueByRole[issues[0].roleId]}
                </p>
              ) : null}
              <div className="ml-auto flex items-center gap-2">
                {/* Ikut muat ulang: kalau event SSE terlewat, simpan berikutnya tidak 409 lagi. */}
                <Button variant="ghost" size="sm" onClick={reload}>
                  {tr('Batalkan')}
                </Button>
                <Button size="sm" disabled={issues.length > 0} onClick={() => setConfirmOpen(true)}>
                  {tr('Simpan')}
                </Button>
              </div>
            </div>
          ) : null}
          <SaveDialog
            open={confirmOpen}
            changes={draftChanges(d, draft)}
            pending={save.isPending}
            onOpenChange={setConfirmOpen}
            onConfirm={() => save.mutate(draftPayload(d, draft))}
          />
          <RoleDialog
            target={roleDialog}
            version={d.version}
            catalog={d.catalog}
            onClose={() => setRoleDialog(null)}
            onSaved={applied}
          />
        </>
      ) : null}
      <HistorySheet open={historyOpen} onOpenChange={setHistoryOpen} />
      <DiscardDialog
        open={guard.pendingHref !== null}
        count={count}
        onStay={guard.stay}
        onLeave={guard.leave}
      />
    </PageBody>
  )
}
