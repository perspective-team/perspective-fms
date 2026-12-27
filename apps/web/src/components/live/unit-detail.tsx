'use client'

import { FUEL_LOW_PCT, fmtDuration, fmtNumber, fmtPct, fmtQty, fmtTimeSec, shiftAt } from '@fms/domain'
import { isHauler } from '@fms/shared'
import { Crosshair, History, MessageSquare, Send, Video, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { SiteLink as Link } from '@/components/site-link'
import { Button } from '@/components/ui/button'
import { PendingAssignLine } from '@/components/units/unit-assign'
import { tr } from '@/lib/i18n'
import { liveOperator } from '@/lib/live/operator'
import { siteNow, useLive, useUnits } from '@/lib/live/store'
import { usePayloadUnit } from '@/lib/materials'
import {
  type DelayCode,
  reasonText,
  type UnitMaster,
  useOperators,
  useUnitAssign,
  useUnitStats,
} from '@/lib/queries'
import { failed } from '@/lib/query-client'
import { useReadOnly } from '@/lib/read-only'
import { CLASS_LABEL } from '@/lib/status'
import { cn } from '@/lib/utils'
import { LoadBadge } from './load-badge'
import { ActivityBadge, StatusBadge } from './status-badge'
import { type EditAccess, EditButton, type EditKind, UnitEditDialog } from './unit-edit'

/** Pensil duduk di kolom kanan `dl` (pr-8), jadi semua nilai tetap rata kanan di garis yang sama. */
function Row({
  label,
  children,
  onEdit,
}: {
  label: string
  children: React.ReactNode
  onEdit?: (() => void) | null
}) {
  return (
    <div className="relative flex items-baseline justify-between gap-3 py-1.5">
      <dt className="text-dense text-ink-2">{label}</dt>
      <dd className="tabular text-right text-dense text-ink">
        {children}
        {onEdit ? (
          <EditButton label={tr('Ubah {0}', label)} onClick={onEdit} className="absolute top-0 -right-8" />
        ) : null}
      </dd>
    </div>
  )
}

/** Level BBM dari sensor tangki: `62% (471 L)`, nada peringatan di bawah FUEL_LOW_PCT; '-' kalau belum ada bacaan. */
function FuelLevelRow({ unitId }: { unitId: string }) {
  const pct = useUnits((s) => s.units[unitId]?.fuel)
  const liters = useUnits((s) => s.units[unitId]?.fuelL)
  if (pct == null) return <Row label={tr('Level fuel')}>-</Row>
  const low = pct < FUEL_LOW_PCT
  return (
    <Row label={tr('Level fuel')}>
      <span className={cn(low && 'font-semibold text-st-delay')}>
        {low ? `${tr('Rendah')} ` : null}
        {fmtPct(pct / 100)}
      </span>
      {liters != null ? <span className="text-ink-3"> ({fmtQty(liters, 'L')})</span> : null}
    </Row>
  )
}

/** Front loading + titik buang yang berlaku (Assign) + baris "Menunggu ..." dump truck. */
function AssignRows({
  unitId,
  onEditFront,
  onEditDump,
}: {
  unitId: string
  onEditFront: (() => void) | null
  onEditDump: (() => void) | null
}) {
  const readOnly = useReadOnly()
  const q = useUnitAssign(unitId)
  const a = q.data?.assignment
  if (failed(q)) return <Row label={tr('Front loading')}>{tr('Data gagal diambil')}</Row>
  return (
    <>
      <Row label={tr('Front loading')} onEdit={onEditFront}>
        {q.isPending ? tr('Memuat') : (a?.load?.name ?? '-')}
      </Row>
      <Row label={tr('Dumping')} onEdit={onEditDump}>
        {q.isPending ? tr('Memuat') : (a?.dump?.name ?? '-')}
        {a?.dumpOverridden ? <span className="text-ink-3"> {tr('(diubah)')}</span> : null}
      </Row>
      {a?.pending ? <PendingAssignLine pending={a.pending} canCancel={!readOnly} className="py-2" /> : null}
    </>
  )
}

export function UnitDetail({
  unitId,
  master,
  delayCodes,
  canUnits,
  access,
}: {
  unitId: string
  master: UnitMaster | undefined
  delayCodes: DelayCode[]
  /** boleh membuka halaman detail unit (tombol Buka detail) */
  canUnits: boolean
  access: EditAccess
}) {
  const readOnly = useReadOnly()
  const [editing, setEditing] = useState<EditKind | null>(null)
  const canDispatch = access.dispatch && !readOnly
  const canCutover = access.cutover && !readOnly
  const edit = (allowed: boolean, kind: EditKind) => (allowed ? () => setEditing(kind) : null)
  const u = useUnits((s) => s.units[unitId])
  const follow = useLive((s) => s.followUnit)
  const select = useLive((s) => s.select)
  const setFollow = useLive((s) => s.setFollow)
  const stats = useUnitStats(unitId)
  const operators = useOperators()
  const crew = shiftAt(siteNow()).code === 'DS' ? 'A' : 'B'
  // operator yang sedang login (sesi tablet atau simulasi), kalau tidak ada operator roster crew ini
  const names = useMemo(() => new Map((operators.data ?? []).map((o) => [o.id, o.name])), [operators.data])
  const operator = liveOperator({
    loggedIn: u?.loggedIn,
    operatorId: u?.operatorId,
    names,
    rosterName: crew === 'A' ? master?.crewAName : master?.crewBName,
  })
  // alasan dari event `units` (live), bukan `reason` snapshot yang basi
  const reasonName = u?.rs ? (delayCodes.find((d) => d.code === u.rs)?.name ?? null) : null
  const over = u?.limit != null && u.spd > u.limit
  const payloadUnit = usePayloadUnit()
  const hauler = isHauler(master?.cls)
  const recent = stats.data?.live ?? u
  // login sudah terlihat di data live sebelum statistik (tiap 15 detik) ikut segar
  const expected = stats.data?.expectedOperatorId
  const waitingFor = u?.loggedIn && u.operatorId === expected ? null : expected
  const editTrips = edit(canCutover && hauler && !!stats.data, 'trips')

  return (
    <section aria-label={tr('Detail {0}', unitId)} className="flex h-full flex-col overflow-hidden">
      <header className="flex items-start gap-3 border-b border-line px-4 py-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="stretch-condensed text-kpi font-semibold text-ink">{unitId}</h2>
          <p className="truncate text-dense text-ink-2">
            {master
              ? `${CLASS_LABEL[master.cls] ?? master.cls} ${master.brand} ${master.model}`
              : tr('Memuat data unit')}
          </p>
        </div>
        {canUnits ? (
          <Button variant="secondary" size="sm" className="ml-auto shrink-0" asChild>
            <Link href={`/units/${unitId}`}>{tr('Buka detail')}</Link>
          </Button>
        ) : (
          <span className="ml-auto" />
        )}
        <button
          type="button"
          onClick={() => select(null)}
          aria-label={tr('Tutup detail unit')}
          className="flex size-8 shrink-0 items-center justify-center rounded-control text-ink-2 hover:bg-surface-2 hover:text-ink"
        >
          <X className="size-4" />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {!u ? (
          <p className="text-ui text-ink-2">
            {tr('Belum ada data live dari unit ini. Data muncul begitu GPS unit mengirim posisi.')}
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            <div
              className={cn(
                'relative flex flex-wrap items-center gap-x-3 gap-y-1',
                canDispatch && u.st !== 'breakdown' && 'pr-8',
              )}
            >
              <StatusBadge status={u.st} reason={reasonText(u.rs, reasonName)} className="text-dense" />
              {u.act && (u.st === 'operating' || u.st === 'delay') ? (
                <ActivityBadge activity={u.act} />
              ) : null}
              {isHauler(u.cls) ? <LoadBadge loaded={u.ld} /> : null}
              {u.st === 'breakdown' ? (
                access.maintenance ? (
                  <Link
                    href="/maintenance"
                    className="ml-auto text-dense text-accent-text underline-offset-4 hover:underline"
                  >
                    {tr('Buka papan Breakdown')}
                  </Link>
                ) : null
              ) : canDispatch ? (
                <EditButton
                  label={tr('Ubah {0}', tr('Status'))}
                  onClick={() => setEditing('status')}
                  className="absolute -top-0.5 right-0"
                />
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div
                className={cn('rounded-control border p-3', over ? 'border-sev-serious/60' : 'border-line')}
              >
                <p className="text-label text-ink-2">Speed</p>
                <p
                  className={cn(
                    'stretch-condensed tabular text-kpi font-semibold',
                    over ? 'text-sev-serious' : 'text-ink',
                  )}
                >
                  {fmtNumber(u.spd)} <span className="text-dense font-medium text-ink-2">{tr('km/jam')}</span>
                </p>
                <p className="text-label text-ink-3">
                  {u.limit != null ? tr('Batas {0} km/jam', u.limit) : tr('Di luar jalan')}
                </p>
              </div>
              <div className="relative rounded-control border border-line p-3">
                {editTrips ? (
                  <EditButton
                    label={tr('Ubah {0}', tr('Ritase'))}
                    onClick={editTrips}
                    className="absolute top-1 right-1"
                  />
                ) : null}
                <p className="text-label text-ink-2">{tr('Ritase shift')}</p>
                <p className="stretch-condensed tabular text-kpi font-semibold text-ink">
                  {fmtNumber(stats.data?.ritase ?? u.rit ?? 0)}
                </p>
                <p className="text-label text-ink-3">
                  {stats.data?.avgCycleS
                    ? tr('Cycle time rata-rata {0} mnt', fmtNumber(stats.data.avgCycleS / 60, 1))
                    : tr('Cycle time belum ada')}
                </p>
              </div>
            </div>

            <dl className={cn('divide-y divide-line-subtle', (canDispatch || canCutover) && 'pr-8')}>
              <Row label={tr('Lokasi')}>{u.loc ?? '-'}</Row>
              <Row label="Operator" onEdit={edit(canDispatch, 'operator')}>
                {operator.name ?? '-'}{' '}
                {operator.scheduled && operator.name ? (
                  <span className="text-label text-ink-3">{tr('terjadwal')} </span>
                ) : null}
                <span className="text-ink-3">Crew {crew}</span>
                {waitingFor ? (
                  <span className="block text-label text-st-delay">
                    {tr('Menunggu login: {0}', names.get(waitingFor) ?? waitingFor)}
                  </span>
                ) : null}
              </Row>
              <Row label={tr('Status sejak')}>
                {u.since
                  ? `${fmtTimeSec(u.since)} (${fmtDuration((siteNow().getTime() - new Date(u.since).getTime()) / 1000)})`
                  : '-'}
              </Row>
              {hauler ? (
                <Row label="Payload" onEdit={editTrips}>
                  {u.payload ? fmtQty(u.payload, payloadUnit(u.fl), 1) : tr('Kosong')}
                </Row>
              ) : null}
              {hauler ? (
                <AssignRows
                  unitId={unitId}
                  onEditFront={edit(canDispatch, 'next_load')}
                  onEditDump={edit(canDispatch, 'next_dump')}
                />
              ) : null}
              <FuelLevelRow unitId={unitId} />
              <Row label="Fuel rate">
                {recent?.fuelLph != null ? fmtQty(recent.fuelLph, tr('L/jam'), 1) : '-'}
              </Row>
              <Row label={tr('Fuel shift ini')} onEdit={edit(canCutover && !!stats.data, 'fuel')}>
                {stats.data ? fmtQty(stats.data.fuelUsedL, 'L') : '-'}
              </Row>
              <Row label={tr('Overspeed shift')}>{stats.data ? fmtNumber(stats.data.overspeed) : '-'}</Row>
              <Row label="HM" onEdit={edit(canCutover && u.hm != null, 'hm')}>
                {u.hm != null ? fmtNumber(u.hm, 1) : '-'}
              </Row>
              <Row label={tr('Data terakhir')}>{recent?.ts ? fmtTimeSec(recent.ts) : '-'}</Row>
            </dl>

            {master?.hasDashcam ? (
              <div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-control border border-dashed border-line bg-surface-2 text-ink-3">
                <Video className="size-5" aria-hidden />
                <span className="text-label">{tr('Snapshot dashcam muncul saat kamera terhubung')}</span>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {editing && u ? (
        <UnitEditDialog
          kind={editing}
          unitId={unitId}
          stats={stats.data}
          status={u.st}
          operatorId={u.loggedIn ? (u.operatorId ?? null) : null}
          hm={u.hm ?? null}
          onClose={() => setEditing(null)}
        />
      ) : null}

      <footer className="grid grid-cols-2 gap-2 border-t border-line p-3">
        {readOnly ? null : (
          <>
            <Button variant="secondary" size="sm" asChild>
              <Link href={`/chat?unit=${unitId}`}>
                <MessageSquare /> Chat
              </Link>
            </Button>
            <Button variant="secondary" size="sm" asChild>
              <Link href={`/dispatch?unit=${unitId}`}>
                <Send /> {tr('Kirim perintah')}
              </Link>
            </Button>
          </>
        )}
        <Button variant="secondary" size="sm" asChild>
          <Link href={`/playback?unit=${unitId}`}>
            <History /> Playback
          </Link>
        </Button>
        <Button
          variant={follow ? 'default' : 'secondary'}
          size="sm"
          aria-pressed={follow}
          onClick={() => setFollow(!follow)}
        >
          <Crosshair /> {follow ? tr('Mengikuti') : tr('Ikuti unit')}
        </Button>
      </footer>
    </section>
  )
}
