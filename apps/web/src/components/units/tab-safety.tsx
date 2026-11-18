'use client'

import { fmtDateTime, fmtNumber, OVERSPEED_LABEL } from '@fms/domain'
import { Badge } from '@/components/live/status-badge'
import { ErrorState, LoadingRows } from '@/components/states/states'
import { fitRiskLabel } from '@/lib/fit-check'
import { tr } from '@/lib/i18n'
import { P2H_SECTIONS } from '@/lib/p2h'
import { ALERT_STATUS, ALERT_TONE, FATIGUE_LEVEL } from '@/lib/status'
import type { UnitPeriod } from '@/lib/units'
import { useUnitTab } from '@/lib/units-queries'
import { cn } from '@/lib/utils'
import type { UnitSafety } from '@/server/modules/units/unit-tabs.service'
import { Stat, TableSection, TD, TH } from './tab-parts'

const P2H_ITEM = new Map<string, string>(P2H_SECTIONS.flatMap((s) => s.items.map((i) => [i.key, i.label])))
const SEV_DOT = { minor: 'bg-st-delay', major: 'bg-sev-serious', critical: 'bg-st-breakdown' } as const
const FATIGUE_DOT = { warning: 'bg-st-delay', critical: 'bg-st-breakdown' } as const

const dash = (v: string | null) => v ?? '-'

function Level({ dot, label }: { dot: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-ink">
      <span aria-hidden className={cn('size-2 rounded-full', dot)} />
      {label}
    </span>
  )
}

/** Tab Keselamatan: overspeed, alert kelelahan, dan sesi login (P2H + bugar selamat) unit di periode ini. */
export function TabSafety({ unitId, period }: { unitId: string; period: UnitPeriod }) {
  const q = useUnitTab<UnitSafety>(unitId, 'safety', period)
  const d = q.data

  if (q.isPending) return <LoadingRows rows={6} />
  if (q.isError || !d)
    return (
      <ErrorState
        message={q.error?.message ?? tr('Data keselamatan gagal dimuat')}
        onRetry={() => void q.refetch()}
      />
    )

  const p2hFailed = d.sessions.filter((s) => s.p2h === 'fail').length

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-3">
        <Stat label="Overspeed" value={fmtNumber(d.overspeeds.length)} />
        <Stat label={tr('Alert kelelahan')} value={fmtNumber(d.fatigue.length)} />
        <Stat label={tr('P2H tidak lolos')} value={fmtNumber(p2hFailed)} />
      </div>

      <TableSection
        title={tr('Kejadian overspeed')}
        empty={tr('Belum ada overspeed di periode ini.')}
        isEmpty={d.overspeeds.length === 0}
      >
        <thead className="sticky top-0 bg-surface-1 text-left">
          <tr className="border-b border-line">
            <th className={TH}>{tr('Jam')}</th>
            <th className={TH}>{tr('Lokasi')}</th>
            <th className={`${TH} text-right`}>{tr('Speed / batas')}</th>
            <th className={TH}>{tr('Tingkat')}</th>
            <th className={TH}>Operator</th>
          </tr>
        </thead>
        <tbody>
          {d.overspeeds.map((o) => (
            <tr key={o.id} className="even:bg-row-alt hover:bg-surface-2">
              <td className={`${TD} tabular text-ink`}>{fmtDateTime(o.startedAt)}</td>
              <td className={`${TD} text-ink-2`}>{dash(o.locationLabel)}</td>
              <td className={`${TD} tabular text-right text-ink`}>
                {fmtNumber(o.maxSpeedKmh, 0)}
                <span className="text-ink-3"> {tr('/ {0} km/jam', fmtNumber(o.speedLimitKmh, 0))}</span>
              </td>
              <td className={TD}>
                <Level dot={SEV_DOT[o.severity]} label={tr(OVERSPEED_LABEL[o.severity])} />
              </td>
              <td className={`${TD} text-ink-2`}>{dash(o.operatorName)}</td>
            </tr>
          ))}
        </tbody>
      </TableSection>

      <TableSection
        title={tr('Kejadian kelelahan')}
        empty={tr('Belum ada alert kelelahan di periode ini.')}
        isEmpty={d.fatigue.length === 0}
      >
        <thead className="sticky top-0 bg-surface-1 text-left">
          <tr className="border-b border-line">
            <th className={TH}>{tr('Jam')}</th>
            <th className={TH}>{tr('Lokasi')}</th>
            <th className={TH}>{tr('Tingkat')}</th>
            <th className={TH}>Operator</th>
            <th className={TH}>Status</th>
          </tr>
        </thead>
        <tbody>
          {d.fatigue.map((f) => (
            <tr key={f.id} className="even:bg-row-alt hover:bg-surface-2">
              <td className={`${TD} tabular text-ink`}>{fmtDateTime(f.createdAt)}</td>
              <td className={`${TD} text-ink-2`}>{dash(f.locationLabel)}</td>
              <td className={TD}>
                <Level dot={FATIGUE_DOT[f.severity]} label={FATIGUE_LEVEL[f.severity]} />
              </td>
              <td className={`${TD} text-ink-2`}>{dash(f.operatorName)}</td>
              <td className={TD}>
                <Badge tone={ALERT_TONE[f.status as keyof typeof ALERT_TONE] ?? 'neutral'}>
                  {ALERT_STATUS[f.status as keyof typeof ALERT_STATUS] ?? f.status}
                </Badge>
              </td>
            </tr>
          ))}
        </tbody>
      </TableSection>

      <TableSection
        title={tr('Sesi login')}
        empty={tr('Belum ada sesi login di periode ini.')}
        isEmpty={d.sessions.length === 0}
      >
        <thead className="sticky top-0 bg-surface-1 text-left">
          <tr className="border-b border-line">
            <th className={TH}>Login</th>
            <th className={TH}>Operator</th>
            <th className={TH}>P2H</th>
            <th className={TH}>{tr('Bugar selamat')}</th>
          </tr>
        </thead>
        <tbody>
          {d.sessions.map((s) => (
            <tr key={s.id} className="even:bg-row-alt hover:bg-surface-2">
              <td className={`${TD} tabular text-ink`}>{fmtDateTime(s.loginAt)}</td>
              <td className={`${TD} text-ink-2`}>{s.operatorName}</td>
              <td className="h-12 border-b border-line-subtle px-4 py-2">
                <P2hCell state={s.p2h} failed={s.p2hFailed} />
              </td>
              <td className="h-12 border-b border-line-subtle px-4 py-2">
                <FitCell risks={s.fitRisks} />
              </td>
            </tr>
          ))}
        </tbody>
      </TableSection>
    </div>
  )
}

function P2hCell({ state, failed }: { state: UnitSafety['sessions'][number]['p2h']; failed: string[] }) {
  if (state === 'none') return <Badge tone="neutral">{tr('Belum')}</Badge>
  if (state === 'pass') return <Badge tone="operating">{tr('Lolos')}</Badge>
  return (
    <div className="flex flex-col items-start gap-1">
      <Badge tone="breakdown">{tr('Tidak lolos')}</Badge>
      {failed.length > 0 ? (
        <ul className="flex flex-col gap-0.5 text-ink-2">
          {failed.map((k) => (
            <li key={k}>{tr(P2H_ITEM.get(k) ?? k)}</li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function FitCell({ risks }: { risks: string[] | null }) {
  if (risks === null) return <Badge tone="neutral">{tr('Belum')}</Badge>
  if (risks.length === 0) return <Badge tone="operating">{tr('Fit')}</Badge>
  return (
    <ul className="flex flex-col gap-0.5">
      {risks.map((k) => (
        <li key={k} className="text-st-delay">
          <span aria-hidden>! </span>
          {tr(fitRiskLabel(k))}
        </li>
      ))}
    </ul>
  )
}
