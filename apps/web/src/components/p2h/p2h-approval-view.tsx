'use client'

import { fmtDateTime, fmtNumber, fmtWeekdayDate, shiftAt } from '@fms/domain'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, CheckCheck, CircleCheck, CircleX, ClipboardList, Clock, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { type Column, type Filter, ListTable } from '@/components/cutover/list-table'
import { ReasonDialog } from '@/components/cutover/reason-dialog'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { confirm } from '@/components/ui/confirm-dialog'
import { DateField } from '@/components/ui/date-field'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ApiError, api } from '@/lib/api'
import { fitRiskLabel } from '@/lib/fit-check'
import { tr } from '@/lib/i18n'
import { siteNow } from '@/lib/live/store'
import {
  isClean,
  isDecidable,
  P2H_STATUS_LABEL,
  type P2hDetail,
  type P2hRow,
  type P2hStatus,
} from '@/lib/p2h-approval'
import { useReadOnly } from '@/lib/read-only'
import { useSitePath } from '@/lib/site-router'
import { cn } from '@/lib/utils'
import { ChecklistTable } from './p2h-checklist'

const errText = (e: unknown) => (e instanceof ApiError ? e.message : tr('Coba lagi sebentar.'))
const shiftText = (r: Pick<P2hRow, 'shiftCode'>) =>
  r.shiftCode === 'DS' ? tr('Shift Siang') : tr('Shift Malam')

const STATUS_ICON = {
  pending: [Clock, 'text-st-delay'],
  approved: [CircleCheck, 'text-st-operating'],
  rejected: [CircleX, 'text-st-breakdown'],
  failed: [TriangleAlert, 'text-st-breakdown'],
  cancelled: [Ban, 'text-ink-3'],
} as const

function Status({ value }: { value: P2hStatus }) {
  const [Icon, color] = STATUS_ICON[value]
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <Icon className={cn('size-4', color)} aria-hidden />
      {P2H_STATUS_LABEL[value]}
    </span>
  )
}

function fitText(r: P2hRow): string {
  if (r.fitRisks === null) return tr('Belum diisi')
  return r.fitRisks === 0 ? tr('Aman') : tr('{0} jawaban berisiko', fmtNumber(r.fitRisks))
}

/** Antrean dan riwayat P2H. Daftarnya dimuat ulang oleh rail (`['p2h']`) tiap ada kabar SSE. */
export function P2hApprovalView() {
  const [tab, setTab] = useState('waiting')
  const [open, setOpen] = useState<number | null>(null)
  return (
    <PageBody className="gap-4">
      <PageHeader
        title={tr('Approval P2H')}
        description={tr('Unit baru boleh mulai kerja setelah P2H operatornya disetujui.')}
      />
      <Tabs value={tab} onValueChange={setTab} className="gap-4">
        <TabsList className="w-fit">
          <TabsTrigger value="waiting" className="flex-none px-3">
            {tr('Menunggu')}
          </TabsTrigger>
          <TabsTrigger value="history" className="flex-none px-3">
            {tr('Riwayat')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="waiting">
          <Waiting onOpen={setOpen} />
        </TabsContent>
        <TabsContent value="history">
          <History onOpen={setOpen} />
        </TabsContent>
      </Tabs>
      <DetailSheet id={open} onClose={() => setOpen(null)} />
    </PageBody>
  )
}

function Waiting({ onOpen }: { onOpen: (id: number) => void }) {
  const qc = useQueryClient()
  const readOnly = useReadOnly()
  const q = useQuery({ queryKey: ['p2h', 'waiting'], queryFn: () => api<P2hRow[]>('/api/p2h') })
  if (q.isPending) return <LoadingRows rows={8} />
  if (!q.data) return <ErrorState message={errText(q.error)} onRetry={() => void q.refetch()} />
  const clean = q.data.filter(isClean)

  const approveClean = () =>
    confirm({
      title: tr('Setujui {0} P2H?', fmtNumber(clean.length)),
      message: tr(
        'Hanya P2H tanpa temuan dan form bugarnya aman. Yang punya temuan tetap harus dibuka satu per satu.',
      ),
      confirmLabel: tr('Setujui'),
      onConfirm: async () => {
        try {
          const r = await api<{ approved: number[] }>('/api/p2h/approve', {
            method: 'POST',
            json: { ids: clean.map((c) => c.id) },
          })
          toast.success(tr('{0} P2H disetujui', fmtNumber(r.approved.length)))
        } catch (e) {
          toast.error(errText(e))
          throw e
        } finally {
          await qc.invalidateQueries({ queryKey: ['p2h'] })
        }
      },
    })

  return (
    <P2hTable
      label={tr('P2H menunggu approval')}
      rows={q.data}
      onOpen={onOpen}
      toolbar={
        readOnly ? null : (
          <Button size="sm" disabled={clean.length === 0} onClick={() => void approveClean()}>
            <CheckCheck aria-hidden /> {tr('Setujui semua tanpa temuan ({0})', fmtNumber(clean.length))}
          </Button>
        )
      }
      empty={{
        icon: ClipboardList,
        title: tr('Tidak ada P2H yang menunggu'),
        description: tr('P2H yang dikirim operator dari tablet muncul di sini.'),
      }}
    />
  )
}

function History({ onOpen }: { onOpen: (id: number) => void }) {
  const [today] = useState(() => shiftAt(siteNow()).shiftDate)
  const [date, setDate] = useState(today)
  const q = useQuery({
    queryKey: ['p2h', 'history', date],
    queryFn: () => api<P2hRow[]>(`/api/p2h?date=${date}`),
  })
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 text-dense text-ink-2">
        <span aria-hidden>{tr('Tanggal')}</span>
        <DateField
          label={tr('Tanggal')}
          value={date}
          max={today}
          onChange={setDate}
          className="h-8 w-40 text-dense"
        />
      </div>
      {q.isPending ? (
        <LoadingRows rows={8} />
      ) : !q.data ? (
        <ErrorState message={errText(q.error)} onRetry={() => void q.refetch()} />
      ) : (
        <P2hTable
          key={date}
          history
          label={tr('Riwayat P2H')}
          rows={q.data}
          onOpen={onOpen}
          empty={{
            icon: ClipboardList,
            title: tr('Belum ada P2H di tanggal ini'),
            description: tr('Pilih tanggal lain untuk melihat P2H sebelumnya.'),
          }}
        />
      )}
    </div>
  )
}

const searchRow = (r: P2hRow) => [r.unitId, r.operatorName, r.decidedByName]

function P2hTable({
  label,
  rows,
  onOpen,
  history = false,
  toolbar,
  empty,
}: {
  label: string
  rows: P2hRow[]
  onOpen: (id: number) => void
  history?: boolean
  toolbar?: React.ReactNode
  empty: React.ComponentProps<typeof ListTable>['empty']
}) {
  const columns: Column<P2hRow>[] = [
    { key: 'unitId', label: 'Unit', cell: (r) => <span className="font-semibold">{r.unitId}</span> },
    { key: 'operatorName', label: 'Operator', cell: (r) => r.operatorName },
    { key: 'shiftCode', label: 'Shift', cell: shiftText },
    {
      key: 'submittedAt',
      label: tr('Dikirim'),
      cell: (r) => <span className="tabular whitespace-nowrap">{fmtDateTime(r.submittedAt)}</span>,
    },
    { key: 'findings', label: tr('Temuan'), numeric: true, cell: (r) => fmtNumber(r.findings) },
    {
      key: 'fitRisks',
      label: tr('Form bugar'),
      cell: (r) => <span className={cn(r.fitRisks ? 'font-semibold text-st-delay' : '')}>{fitText(r)}</span>,
    },
  ]
  if (history)
    columns.push(
      { key: 'status', label: 'Status', cell: (r) => <Status value={r.status} /> },
      { key: 'decidedByName', label: tr('Diputuskan oleh'), cell: (r) => r.decidedByName ?? '-' },
    )
  const filters: Filter<P2hRow>[] = [
    {
      key: 'findings',
      label: tr('Temuan'),
      all: tr('Semua temuan'),
      options: [
        { value: 'yes', label: tr('Ada temuan') },
        { value: 'no', label: tr('Tanpa temuan') },
      ],
      match: (r, v) => r.findings > 0 === (v === 'yes'),
    },
    {
      key: 'shift',
      label: 'Shift',
      all: tr('Semua shift'),
      options: [
        { value: 'DS', label: tr('Shift Siang') },
        { value: 'NS', label: tr('Shift Malam') },
      ],
      match: (r, v) => r.shiftCode === v,
    },
  ]
  if (history)
    filters.push({
      key: 'status',
      label: 'Status',
      all: tr('Semua status'),
      options: Object.entries(P2H_STATUS_LABEL).map(([value, text]) => ({ value, label: text })),
      match: (r, v) => r.status === v,
    })
  return (
    <ListTable
      label={label}
      rows={rows}
      columns={columns}
      rowKey={(r) => r.id}
      search={searchRow}
      searchLabel={tr('Cari unit atau operator')}
      filters={filters}
      initialSort={{ key: 'submittedAt', dir: history ? 'desc' : 'asc' }}
      toolbar={toolbar}
      empty={empty}
      actions={(r) => (
        <Button
          variant="outline"
          size="sm"
          aria-label={tr('Buka P2H {0}', r.unitId)}
          onClick={() => onOpen(r.id)}
        >
          {tr('Buka')}
        </Button>
      )}
    />
  )
}

function DetailSheet({ id, onClose }: { id: number | null; onClose: () => void }) {
  const q = useQuery({
    queryKey: ['p2h', 'detail', id],
    queryFn: () => api<P2hDetail>(`/api/p2h/${id}`),
    enabled: id !== null,
  })
  return (
    <Sheet open={id !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        className="w-full gap-0 overflow-y-auto border-line p-0 sm:max-w-[600px]"
        data-testid="p2h-approval-sheet"
      >
        {q.data ? (
          <Detail d={q.data} />
        ) : (
          <div className="p-6">
            <SheetHeader className="sr-only">
              <SheetTitle>{tr('Rincian P2H')}</SheetTitle>
              <SheetDescription>{tr('Memuat')}</SheetDescription>
            </SheetHeader>
            {q.isError ? (
              <ErrorState message={errText(q.error)} onRetry={() => void q.refetch()} />
            ) : (
              <LoadingRows rows={8} />
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}

function Detail({ d }: { d: P2hDetail }) {
  const qc = useQueryClient()
  const readOnly = useReadOnly()
  const path = useSitePath()
  const [busy, setBusy] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const refresh = () => qc.invalidateQueries({ queryKey: ['p2h'] })

  const approve = async () => {
    setBusy(true)
    try {
      await api('/api/p2h/approve', { method: 'POST', json: { ids: [d.id] } })
      toast.success(tr('P2H {0} disetujui', d.unitId))
    } catch (e) {
      toast.error(errText(e))
    } finally {
      // gagal biasanya karena sudah diputuskan orang lain: tampilkan status terbarunya
      await refresh()
      setBusy(false)
    }
  }

  return (
    <>
      <SheetHeader className="gap-2 border-b border-line p-5 pr-12">
        <SheetTitle className="text-section font-semibold text-ink">
          {d.unitId}, {d.operatorName}
        </SheetTitle>
        <SheetDescription className="text-ui text-ink-2">
          {[d.form.title, d.form.docNo, d.form.revision].filter(Boolean).join(', ')}
        </SheetDescription>
      </SheetHeader>

      <div className="flex flex-col gap-5 p-5">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-dense">
          <Item label="Status">
            <Status value={d.status} />
          </Item>
          <Item label="Shift">
            {shiftText(d)}, {fmtWeekdayDate(d.shiftDate)}
          </Item>
          <Item label={tr('Dikirim')}>{fmtDateTime(d.submittedAt)}</Item>
          <Item label={tr('HM awal')}>{d.form.hm === null ? '-' : fmtNumber(d.form.hm, 1)}</Item>
          <Item label={tr('Temuan')}>{fmtNumber(d.findings)}</Item>
          <Item label={tr('Form bugar')}>
            {d.risks?.length ? (
              <span className="font-semibold text-st-delay">
                {d.risks.map((k) => tr(fitRiskLabel(k))).join(', ')}
              </span>
            ) : (
              fitText(d)
            )}
          </Item>
          {d.decidedAt ? (
            <Item label={tr('Diputuskan oleh')} wide>
              {d.decidedByName}, {fmtDateTime(d.decidedAt)}
            </Item>
          ) : null}
          {d.rejectReason ? (
            <Item label={tr('Alasan ditolak')} wide>
              {d.rejectReason}
            </Item>
          ) : null}
          {d.form.note ? (
            <Item label={tr('Catatan operator')} wide>
              {d.form.note}
            </Item>
          ) : null}
        </dl>

        {d.status === 'approved' ? (
          <div className="flex flex-wrap items-center gap-4">
            {/* PNG dari API yang butuh login, tidak lewat pengoptimal gambar */}
            <img
              src={path(`/api/p2h/${d.id}/qr`)}
              alt={tr('QR softcopy P2H {0}', d.unitId)}
              className="size-40 rounded-control"
            />
            <p className="min-w-40 flex-1 text-dense text-ink-2">
              {tr('Siapa pun yang scan QR ini bisa membuka softcopy P2H tanpa login.')}
            </p>
          </div>
        ) : null}

        <section aria-label={tr('Checklist P2H')} className="flex flex-col gap-2">
          <h3 className="text-ui font-semibold text-ink">{tr('Checklist P2H')}</h3>
          <ChecklistTable items={d.form.items} />
        </section>
      </div>

      {d.status === 'pending' && !readOnly ? (
        <div className="sticky bottom-0 mt-auto flex flex-wrap items-center justify-end gap-2 border-t border-line bg-surface-1 p-4">
          {isDecidable(d) ? null : (
            <p className="mr-auto text-dense text-ink-2">{tr('Menunggu operator mengisi form bugar.')}</p>
          )}
          <Button variant="outline" disabled={!isDecidable(d) || busy} onClick={() => setRejecting(true)}>
            {tr('Tolak')}
          </Button>
          <Button disabled={!isDecidable(d) || busy} onClick={() => void approve()}>
            {tr('Setujui')}
          </Button>
        </div>
      ) : null}
      {rejecting ? (
        <ReasonDialog
          title={tr('Tolak P2H {0}?', d.unitId)}
          description={tr('Operator mengisi ulang P2H di tablet dan membaca alasan ini.')}
          reasonLabel={tr('Alasan ditolak')}
          reasonRequired
          destructive
          submitLabel={tr('Tolak')}
          onClose={() => setRejecting(false)}
          onSubmit={async (reason) => {
            try {
              await api(`/api/p2h/${d.id}/reject`, { method: 'POST', json: { reason } })
            } finally {
              await refresh()
            }
            return tr('P2H {0} ditolak', d.unitId)
          }}
        />
      ) : null}
    </>
  )
}

function Item({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={cn(wide && 'col-span-2')}>
      <dt className="text-label text-ink-2">{label}</dt>
      <dd className="tabular text-ink">{children}</dd>
    </div>
  )
}
