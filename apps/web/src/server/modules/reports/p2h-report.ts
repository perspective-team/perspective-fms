/** Laporan P2H & kesiapan kerja: baris dan ringkasan dari data mentah (murni, tanpa IO). */
import { type Crew, type P2hDangerCodes, p2hAction, SHIFT_NAMES, tzLabel } from '@fms/domain'
import type { SessionSource, ShiftCode } from '@fms/shared'
import { fitRiskLabel } from '@/lib/fit-check'
import { localized, tr, trData } from '@/lib/i18n'
import {
  legacyP2hLabel,
  type P2hFindingView,
  type P2hItemAnswer,
  type P2hSessionDetail,
  p2hFindingViews,
  type StoredP2h,
} from '@/lib/p2h'
import { p2hState } from '../attendance/attendance.rows'
import { FMT, type SheetSpec } from './excel'

/** Satu operator di satu shift. Sesi = sesi terakhirnya di shift itu (null semua = terjadwal tapi tanpa sesi). */
export type RawP2hShift = {
  shiftDate: string
  shiftCode: ShiftCode
  operatorId: string
  name: string
  employeeNo: string | null
  crew: Crew
  unitId: string | null
  loginAt: Date | null
  p2h: StoredP2h
  /** form bugar: kunci jawaban berisiko (kosong = fit), null = belum mengisi */
  fitRisks: string[] | null
  fitAt: Date | null
  /** sesi terakhir di shift itu (null = terjadwal tanpa sesi): kunci rincian P2H */
  sessionId: number | null
}

const P2H_RESULT = localized({ pass: 'Lulus', fail: 'Gagal', none: 'Belum P2H' })
const FIT_RESULT = localized({ fit: 'Fit', unfit: 'Belum fit', none: 'Belum isi' })

/** "Rem [A]: bocor; Lampu [B]" */
export const findingsText = (list: P2hFindingView[]) =>
  list
    .map((f) => `${trData(f.label)}${f.code ? ` [${f.code}]` : ''}${f.reason ? `: ${f.reason}` : ''}`)
    .join('; ')

export function p2hReportRow(r: RawP2hShift) {
  const state = p2hState(r.p2h)
  const findings = [...p2hFindingViews(r.p2h, 'failed'), ...p2hFindingViews(r.p2h, 'warnings')]
  const fit = r.fitRisks === null ? 'none' : r.fitRisks.length === 0 ? 'fit' : 'unfit'
  const p2hAt = r.p2h ? (r.p2h.at ? new Date(r.p2h.at) : r.loginAt) : null
  return {
    date: r.shiftDate,
    shift: trData(SHIFT_NAMES[r.shiftCode]),
    crew: r.crew,
    name: r.name,
    employeeNo: r.employeeNo,
    unitId: r.unitId,
    p2h: P2H_RESULT[state],
    findingCount: findings.length,
    findings: findingsText(findings),
    p2hAt,
    fit: FIT_RESULT[fit],
    fitRisks: (r.fitRisks ?? []).map((k) => tr(fitRiskLabel(k))).join(', '),
    fitAt: r.fitAt,
    // dipakai ringkasan dan rincian sesi di pratinjau, tidak jadi kolom
    p2hState: state,
    fitState: fit,
    sessionId: r.sessionId,
  }
}

export type P2hReportRow = ReturnType<typeof p2hReportRow>

export function p2hSummary(rows: readonly P2hReportRow[]) {
  const n = (f: (r: P2hReportRow) => boolean) => rows.filter(f).length
  const done = n((r) => r.p2hState !== 'none')
  return {
    total: rows.length,
    done,
    donePct: rows.length > 0 ? done / rows.length : null,
    failed: n((r) => r.p2hState === 'fail'),
    notDone: rows.length - done,
    unfit: n((r) => r.fitState === 'unfit'),
    fitMissing: n((r) => r.fitState === 'none'),
    findings: rows.reduce((a, r) => a + r.findingCount, 0),
  }
}

/** Satu sesi operator untuk rincian P2H (tanpa `operator.sim_profile`). `items` = poin template sesi itu. */
export type RawP2hSession = {
  id: number
  shiftDate: string
  shiftCode: ShiftCode
  unitId: string
  source: SessionSource
  operatorName: string
  employeeNo: string | null
  crew: Crew
  p2h: StoredP2h
  loginAt: Date
  templateTitle: string | null
  docNo: string | null
  revision: string | null
  dangerCodes: P2hDangerCodes | null
  items: {
    key: string
    sectionCode: string | null
    sectionTitle: string | null
    label: string
    dangerCode: string
  }[]
  slept6h: boolean | null
  onMedication: boolean | null
  hasProblem: boolean | null
  ready: boolean | null
  fitAt: Date | null
}

/** Rincian satu sesi: jawaban tiap poin (template, atau kunci jawaban untuk sesi tanpa template) + form bugar. */
export function p2hSessionDetail(r: RawP2hSession): P2hSessionDetail {
  const p = r.p2h
  const answers = p?.items ?? {}
  const snap = p?.findings ?? {}
  const reason = (k: string) => p?.reasons?.[k] ?? null
  const items: P2hItemAnswer[] =
    r.items.length > 0
      ? r.items.map((i) => ({
          key: i.key,
          section: i.sectionTitle ?? i.sectionCode,
          label: i.label,
          ok: answers[i.key] ?? null,
          reason: reason(i.key),
          code: i.dangerCode,
          // poin X pakai snapshot saat dikirim (template bisa berubah sesudahnya)
          action: snap[i.key]?.action ?? p2hAction(r.dangerCodes ?? {}, i.dangerCode),
        }))
      : Object.entries(answers).map(([key, ok]) => ({
          key,
          section: null,
          label: snap[key]?.label ?? legacyP2hLabel(key) ?? key,
          ok,
          reason: reason(key),
          code: snap[key]?.code ?? null,
          action: snap[key]?.action ?? null,
        }))
  const fitDone = r.fitAt !== null
  return {
    sessionId: r.id,
    shiftDate: r.shiftDate,
    shiftName: SHIFT_NAMES[r.shiftCode],
    crew: r.crew,
    operatorName: r.operatorName,
    employeeNo: r.employeeNo,
    unitId: r.unitId,
    source: r.source,
    p2h: {
      state: p2hState(p),
      at: p ? (p.at ?? r.loginAt.toISOString()) : null,
      hm: p?.hm ?? null,
      note: p?.note ?? null,
      template: r.templateTitle ? { title: r.templateTitle, docNo: r.docNo, revision: r.revision } : null,
      items,
      findings: [...p2hFindingViews(p, 'failed'), ...p2hFindingViews(p, 'warnings')],
    },
    fit: fitDone
      ? {
          at: (r.fitAt as Date).toISOString(),
          answers: {
            slept6h: r.slept6h === true,
            medication: r.onMedication === true,
            problem: r.hasProblem === true,
            ready: r.ready === true,
          },
        }
      : null,
  }
}

/** Lembar laporan (pratinjau, cetak, Excel, CSV memakai lembar yang sama). */
export function p2hSheets(raws: readonly RawP2hShift[]): SheetSpec[] {
  const rows = raws.map(p2hReportRow)
  const tz = tzLabel()
  return [
    {
      name: tr('Ringkasan'),
      summary: true,
      columns: [
        { header: tr('Operator per shift'), key: 'total', numFmt: FMT.int, width: 18 },
        { header: tr('P2H selesai'), key: 'done', numFmt: FMT.int, width: 12 },
        { header: tr('% P2H selesai'), key: 'donePct', numFmt: FMT.pct, width: 14 },
        { header: tr('P2H gagal'), key: 'failed', numFmt: FMT.int, width: 11 },
        { header: tr('Belum P2H'), key: 'notDone', numFmt: FMT.int, width: 11 },
        { header: tr('Total temuan'), key: 'findings', numFmt: FMT.int, width: 13 },
        { header: tr('Belum fit'), key: 'unfit', numFmt: FMT.int, width: 11 },
        { header: tr('Belum isi form bugar'), key: 'fitMissing', numFmt: FMT.int, width: 20 },
      ],
      rows: [p2hSummary(rows)],
    },
    {
      name: tr('P2H per operator'),
      note: tr('Sesi terakhir operator di tiap shift. Jam dalam {0}.', tz),
      columns: [
        { header: tr('Tanggal'), key: 'date', width: 12 },
        { header: 'Shift', key: 'shift', width: 12 },
        { header: 'Crew', key: 'crew', width: 6 },
        { header: 'Operator', key: 'name', width: 24 },
        { header: tr('NIK'), key: 'employeeNo', width: 14 },
        { header: 'Unit', key: 'unitId', width: 9 },
        { header: tr('Hasil P2H'), key: 'p2h', width: 11 },
        { header: tr('Jumlah temuan'), key: 'findingCount', numFmt: FMT.int, width: 10 },
        { header: tr('Temuan'), key: 'findings', width: 40 },
        { header: tr('Waktu P2H ({0})', tz), key: 'p2hAt', numFmt: FMT.dt, width: 18 },
        { header: tr('Kesiapan kerja'), key: 'fit', width: 13 },
        { header: tr('Jawaban berisiko'), key: 'fitRisks', width: 30 },
        { header: tr('Waktu form bugar ({0})', tz), key: 'fitAt', numFmt: FMT.dt, width: 18 },
      ],
      rows,
    },
  ]
}
