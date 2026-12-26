'use client'

import {
  checkHmEnd,
  fmtDuration,
  fmtHmInput,
  fmtNumber,
  fmtQty,
  fmtTime,
  parseHm,
  shiftOverdue,
  shiftOverdueMin,
} from '@fms/domain'
import type { SessionSummary, UnitStatus } from '@fms/shared'
import { useQuery } from '@tanstack/react-query'
import { Check, ChevronLeft, LogOut, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ErrorState, Skeleton } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { RequiredMark } from '@/components/ui/label'
import { ApiError, api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { siteNow } from '@/lib/live/store'
import { failed } from '@/lib/query-client'
import { STATUS_DOT, STATUS_LABEL, STATUS_ORDER } from '@/lib/status'
import { cn } from '@/lib/utils'
import { HmField } from './hm-field'
import { LAYER } from './layers'
import { clearDrafts, readDraft, saveDraft } from './local'
import { flushBeforeClose } from './offline-queue'

/** Data tampilan ringkasan yang tidak ada di `SessionSummary` (diambil dari state tablet). */
export type ShiftInfo = {
  unitId: string
  operatorName: string | null
  shiftName: string
  loginAt: string
  /** unit sedang breakdown: tetap Breakdown setelah shift selesai, bukan Standby */
  inBreakdown?: boolean
  /** kode material ke nama (dari ringkasan server) */
  materialNames?: Record<string, string>
}

/** Hasil Shift selesai. `null` = sesi sudah ditutup sebelumnya (mis. ketuk dua kali), langsung ke login. */
export type ShiftEndResult = { summary: SessionSummary; info: ShiftInfo } | null

type ShiftSummaryResponse = {
  summary: SessionSummary
  loginAt: string
  endsAt: string
  /** shift milik sesi (bisa beda dengan shift sekarang kalau operator lembur) */
  shiftName: string
  hmStart: number | null
  prevHm: number | null
  liveHm: number | null
  /** HM akhir menurut sistem: isian awal kolom HM akhir, null = unit belum punya angka HM */
  hmEnd: number | null
  materialNames: Record<string, string>
}

/** Status yang selalu tampil di ringkasan walau 0; status lain cuma kalau ada durasinya. */
const BASE_STATUSES: UnitStatus[] = ['operating', 'standby', 'delay', 'breakdown']

/**
 * Tombol Shift selesai, kuning (warna utama, keputusan Abel 8 Nov). Tablet: di panel kanan bersama penugasan;
 * HP: di bar atas. Lewat jam shift: baris kedua "Lewat n mnt" (pita merah di bar atas tetap tampil).
 */
export function ShiftEndButton({
  endsAt,
  now,
  onClick,
  className,
}: {
  endsAt: string
  /** jam site sekarang (bar atas sudah berdetak tiap detik) */
  now: Date
  onClick: () => void
  className?: string
}) {
  const end = new Date(endsAt)
  const late = shiftOverdue(end, now)
  return (
    <Button size="touch" onClick={onClick} className={cn('gap-2 text-left', className)}>
      <LogOut aria-hidden />
      <span className="flex flex-col leading-tight">
        <span className="font-semibold whitespace-nowrap">{tr('Shift selesai')}</span>
        {late ? (
          <span className="tabular text-label font-medium whitespace-nowrap">
            {tr('Lewat {0} mnt', fmtNumber(shiftOverdueMin(end, now)))}
          </span>
        ) : null}
      </span>
    </Button>
  )
}

/** Modal konfirmasi sebelum lembar HM akhir: Shift selesai tidak bisa dibatalkan setelah dikirim. */
export function ShiftEndConfirm({ onCancel, onConfirm }: { onCancel: () => void; onConfirm: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])
  return (
    <div
      className={cn(
        'fixed inset-0 flex items-center justify-center bg-bg/80 p-6 max-md:p-4',
        LAYER.toastModal,
      )}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={tr('Batal')}
        onClick={onCancel}
        className="absolute inset-0 cursor-default"
      />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="shift-end-confirm-title"
        className="relative flex w-full max-w-[560px] flex-col gap-5 rounded-float border border-line bg-surface-1 p-6 shadow-float max-md:gap-4 max-md:p-4"
      >
        <div className="flex items-center gap-4">
          <span className="flex size-14 shrink-0 items-center justify-center rounded-control bg-accent text-accent-ink">
            <LogOut className="size-7" aria-hidden />
          </span>
          <h2 id="shift-end-confirm-title" className="text-title font-semibold text-ink">
            {tr('Selesaikan shift sekarang?')}
          </h2>
        </div>
        <p className="text-section text-ink-2">
          {tr('Berikutnya isi HM akhir dari HM meter unit. Setelah dikirim, tablet kembali ke layar masuk.')}
        </p>
        <div className="flex gap-3 max-md:flex-col-reverse max-md:gap-2">
          <Button variant="secondary" size="touch" className="max-md:w-full" onClick={onCancel}>
            <X /> {tr('Batal')}
          </Button>
          <Button size="touch" className="min-w-0 md:flex-1 max-md:w-full" onClick={onConfirm}>
            <LogOut /> {tr('Ya, isi HM akhir')}
          </Button>
        </div>
      </div>
    </div>
  )
}

function Fact({ label, value, wide }: { label: string; value: React.ReactNode; wide?: boolean }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-0.5', wide && 'col-span-2')}>
      <dt className="text-dense text-ink-2">{label}</dt>
      <dd className="tabular text-title font-semibold wrap-break-word text-ink max-md:text-section">
        {value}
      </dd>
    </div>
  )
}

/** Lama per status: satu batang bertumpuk + daftar (titik warna + label + durasi, tidak pernah warna saja). */
function StatusTimes({ seconds }: { seconds: SessionSummary['statusSeconds'] }) {
  const rows = STATUS_ORDER.filter((s) => BASE_STATUSES.includes(s) || (seconds[s] ?? 0) > 0).map((s) => ({
    status: s,
    sec: seconds[s] ?? 0,
  }))
  const total = rows.reduce((a, r) => a + r.sec, 0)
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-dense font-medium text-ink-2">{tr('Lama per status')}</h3>
      {total === 0 ? (
        <p className="text-section text-ink-2">{tr('Belum ada catatan status di shift ini.')}</p>
      ) : (
        <>
          <div aria-hidden className="flex h-3 overflow-hidden rounded-full bg-surface-3">
            {rows
              .filter((r) => r.sec > 0)
              .map((r) => (
                <span
                  key={r.status}
                  className={STATUS_DOT[r.status]}
                  style={{ width: `${(r.sec / total) * 100}%` }}
                />
              ))}
          </div>
          <ul className="grid grid-cols-4 gap-3 max-md:grid-cols-2">
            {rows.map((r) => (
              <li key={r.status} className="flex min-w-0 flex-col gap-0.5">
                <span className="flex items-center gap-2 text-dense text-ink-2">
                  <span aria-hidden className={cn('size-2.5 shrink-0 rounded-full', STATUS_DOT[r.status])} />
                  {STATUS_LABEL[r.status]}
                </span>
                <span className="tabular text-section font-semibold text-ink">{fmtDuration(r.sec)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

/** Ringkasan shift baca saja, dipakai di lembar Shift selesai dan layar sesudahnya. */
function SummaryCard({
  summary,
  info,
  workSeconds,
  showHm,
}: {
  summary: SessionSummary
  info: ShiftInfo
  workSeconds: number
  showHm?: boolean
}) {
  const hasCycles = summary.unitKind !== 'support'
  const gap =
    summary.hmStart != null && summary.hmEnd != null
      ? Math.round((summary.hmEnd - summary.hmStart) * 10) / 10
      : null
  return (
    <section
      aria-label={tr('Ringkasan shift')}
      className="flex flex-col gap-5 rounded-control border border-line bg-surface-1 p-6 max-md:gap-4 max-md:p-4"
    >
      <dl className="grid grid-cols-4 gap-x-6 gap-y-4 max-md:grid-cols-2 max-md:gap-x-4 max-md:gap-y-3">
        <Fact label={tr('Operator')} value={info.operatorName ?? '-'} />
        <Fact label={tr('Unit')} value={info.unitId} />
        <Fact label={tr('Shift')} value={info.shiftName} />
        <Fact label={tr('Jam mulai')} value={fmtTime(info.loginAt)} />
        <Fact label={tr('Durasi kerja')} value={fmtDuration(workSeconds)} />
        {hasCycles ? (
          <Fact
            label={summary.unitKind === 'loader' ? tr('Ritase dimuat') : tr('Ritase')}
            value={fmtNumber(summary.cycles ?? 0)}
          />
        ) : null}
        {hasCycles ? (
          <Fact
            label={tr('Produksi')}
            wide={(summary.production?.length ?? 0) > 1}
            value={
              summary.production && summary.production.length > 0
                ? summary.production
                    .map((p) => `${info.materialNames?.[p.material] ?? p.material} ${fmtQty(p.qty, p.unit)}`)
                    .join(', ')
                : tr('Belum ada')
            }
          />
        ) : null}
      </dl>
      {showHm ? (
        <dl className="grid grid-cols-4 gap-x-6 gap-y-4 border-t border-line pt-4 max-md:grid-cols-2 max-md:gap-x-4 max-md:gap-y-3">
          <Fact label={tr('HM awal')} value={summary.hmStart != null ? fmtHmInput(summary.hmStart) : '-'} />
          <Fact label={tr('HM akhir')} value={summary.hmEnd != null ? fmtHmInput(summary.hmEnd) : '-'} />
          <Fact label={tr('Selisih HM')} value={gap != null ? `${fmtNumber(gap, 1)} ${tr('jam')}` : '-'} />
        </dl>
      ) : null}
      <div className="border-t border-line pt-4">
        <StatusTimes seconds={summary.statusSeconds} />
      </div>
    </section>
  )
}

function SummarySkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={tr('Memuat ringkasan shift')}
      className="flex flex-col gap-6"
    >
      <Skeleton className="h-64 max-md:h-96" />
      <Skeleton className="h-32 max-w-4xl max-md:h-56" />
    </div>
  )
}

/**
 * Lembar Shift selesai: ringkasan sampai sekarang (baca saja) dan HM akhir. Kolom HM akhir terisi HM sistem,
 * operator mengganti kalau HM meter berbeda (Abel 16 Des). Dicek langsung saat mengetik dengan aturan yang sama
 * dengan server; selisih HM besar butuh tekan kedua ("Ya, HM sudah benar").
 */
export function ShiftEndSheet({
  sessionId,
  info,
  onClose,
  onDone,
}: {
  sessionId: number
  /** jam login dan nama shift diambil dari ringkasan server (shift milik sesi) */
  info: Omit<ShiftInfo, 'loginAt' | 'shiftName' | 'materialNames'>
  onClose: () => void
  onDone: (r: ShiftEndResult) => void
}) {
  const q = useQuery({
    queryKey: ['tablet-shift-summary'],
    queryFn: () => api<ShiftSummaryResponse>('/api/tablet/shift-summary'),
    gcTime: 0,
    staleTime: 0,
    retry: false,
  })
  // angka yang sudah diketik bertahan sesudah halaman dimuat ulang (dihapus saat sesi berakhir)
  const [draft] = useState(() => readDraft<string>('hm', sessionId))
  const [hmText, setHmText] = useState(draft ?? '')
  const [hmTouched, setHmTouched] = useState(draft !== null)
  const [armed, setArmed] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const [serverWarning, setServerWarning] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // kunci langsung (sebelum render ulang) supaya ketuk dua kali cepat tidak mengirim dua request
  const sending = useRef(false)

  // sesi sudah ditutup di tempat lain: langsung kembali ke login
  const closed = q.error instanceof ApiError && q.error.status === 401
  useEffect(() => {
    if (closed) onDone(null)
  }, [closed, onDone])

  // batal: angka yang diketik jangan muncul lagi berjam-jam kemudian sebagai bacaan HM terakhir
  const cancel = useCallback(() => {
    clearDrafts()
    onClose()
  }, [onClose])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sending.current) cancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cancel])

  const d = q.data
  // isian awal = HM sistem, selama operator belum mengetik sendiri
  useEffect(() => {
    if (!hmTouched && d?.hmEnd != null) setHmText(fmtHmInput(d.hmEnd))
  }, [d?.hmEnd, hmTouched])
  const fullInfo: ShiftInfo | null = d
    ? { ...info, loginAt: d.loginAt, shiftName: d.shiftName, materialNames: d.materialNames }
    : null
  const workSeconds = d
    ? Math.max(
        d.summary.workSeconds,
        Math.round((siteNow().getTime() - new Date(d.loginAt).getTime()) / 1000),
      )
    : 0
  // batas bawah sama dengan server: HM awal sesi, kalau belum ada HM terakhir unit
  const lower = d ? (d.hmStart ?? d.prevHm) : null
  const hm = parseHm(hmText)
  const invalid = hmText.trim() !== '' && hm === null
  const check = hm !== null ? checkHmEnd({ hmEnd: hm, hmStart: lower, workSeconds }) : null
  const below = check !== null && !check.ok
  // peringatan selisih besar hanya kalau HM awal sesi ada (aturan server)
  const largeGap = !!(check?.ok && check.largeGap) && d?.hmStart != null
  const ready = !!d && hm !== null && !below

  const errorText = invalid
    ? tr('Desimal pakai koma, maksimal 1 angka di belakang koma, contoh 12345,6')
    : below && hm !== null && lower != null
      ? d?.hmStart != null
        ? tr(
            'HM akhir {0} lebih kecil dari HM awal ({1}). Cek lagi angka di HM meter.',
            fmtHmInput(hm),
            fmtHmInput(lower),
          )
        : tr(
            'HM akhir {0} lebih kecil dari HM terakhir unit ({1}). Cek lagi angka di HM meter.',
            fmtHmInput(hm),
            fmtHmInput(lower),
          )
      : serverError
  const warningText =
    largeGap && check?.ok
      ? tr(
          'Selisih HM {0} jam, padahal kerja {1} jam. Cek lagi HM meter, lalu konfirmasi.',
          fmtNumber(check.gapHours, 1),
          fmtNumber(workSeconds / 3600, 1),
        )
      : serverWarning
  // pesan merah/kuning baru: geser ke tengah layar supaya tidak tertutup bar tombol (di HP ringkasan panjang)
  const alertText = errorText ?? warningText
  useEffect(() => {
    if (alertText) document.getElementById('shift-end-hm-hint')?.scrollIntoView({ block: 'center' })
  }, [alertText])
  const messageText =
    hm !== null && lower != null && check?.ok
      ? tr('Naik {0} jam dari HM awal.', fmtNumber(check.gapHours, 1))
      : tr('Baca angka di HM meter unit.')

  async function submit() {
    if (!ready || sending.current) return
    if ((largeGap || serverWarning) && !armed) {
      setArmed(true)
      return
    }
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      // sesudah sesi ditutup, laporan yang tertinggal cuma jadi catatan: kirim dulu selagi masih bisa berlaku
      await flushBeforeClose()
      const r = await api<{ summary: SessionSummary }>('/api/tablet/shift-end', {
        method: 'POST',
        json: { hm, confirmLargeGap: armed },
      })
      if (fullInfo) onDone({ summary: r.summary, info: fullInfo })
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        onDone(null)
        return
      }
      if (e instanceof ApiError && e.code === 'HM_LARGE_GAP') {
        // server menghitung jam kerja sedikit beda: minta konfirmasi kedua
        setServerWarning(e.message)
        setArmed(true)
      } else if (e instanceof ApiError && e.code === 'HM_BELOW_START') {
        setServerError(e.message)
      } else {
        setError(e instanceof ApiError ? e.message : tr('Shift belum bisa ditutup, coba lagi'))
      }
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  const statusLine = !d
    ? null
    : hm === null
      ? tr('Isi HM akhir dulu.')
      : below
        ? d?.hmStart != null
          ? tr('HM akhir lebih kecil dari HM awal.')
          : tr('HM akhir lebih kecil dari HM terakhir unit.')
        : armed
          ? tr('Angka HM sudah dicek? Tekan sekali lagi untuk menutup shift.')
          : info.inBreakdown
            ? tr('Setelah shift selesai, unit tetap Breakdown dan tablet kembali ke layar masuk.')
            : tr('Setelah shift selesai, unit jadi Standby dan tablet kembali ke layar masuk.')

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="shift-end-title"
      className={cn('fixed inset-0 flex flex-col overflow-y-auto bg-bg', LAYER.sheet)}
    >
      <div className="flex flex-col gap-6 p-8 max-md:gap-4 max-md:p-4">
        <div className="flex flex-col gap-1">
          <h1 id="shift-end-title" className="text-title font-semibold text-ink">
            {tr('Shift selesai')}
          </h1>
          <p className="text-section text-ink-2">
            {tr('Cek ringkasan shift, lalu isi HM akhir dari HM meter unit.')}
          </p>
        </div>

        {q.isPending ? (
          <SummarySkeleton />
        ) : failed(q) ? (
          closed ? null : (
            <ErrorState
              title={tr('Ringkasan shift belum bisa dimuat')}
              message={q.error.message}
              onRetry={() => void q.refetch()}
            />
          )
        ) : fullInfo && d ? (
          <>
            <SummaryCard summary={d.summary} info={fullInfo} workSeconds={workSeconds} />
            <section aria-labelledby="shift-end-hm-title" className="flex flex-col gap-3">
              <h2 id="shift-end-hm-title" className="text-section font-semibold text-ink">
                {tr('HM akhir (jam)')}
                <RequiredMark srLabel={tr('wajib')} />
              </h2>
              <HmField
                id="shift-end-hm"
                label={tr('HM sekarang di HM meter unit')}
                refLabel={d.hmStart != null ? tr('HM awal shift ini') : tr('HM terakhir tercatat')}
                refValue={lower}
                refHint={
                  lower != null
                    ? tr('HM akhir harus sama atau lebih besar dari angka ini.')
                    : tr('Belum ada catatan HM untuk unit ini.')
                }
                hint={tr('Terisi dari HM sistem, ganti kalau angka di HM meter berbeda.')}
                value={hmText}
                onChange={(text) => {
                  setHmTouched(true)
                  setHmText(text)
                  saveDraft('hm', sessionId, text)
                  // angka berubah: konfirmasi dan pesan server lama tidak berlaku lagi
                  setArmed(false)
                  setServerError(null)
                  setServerWarning(null)
                }}
                error={errorText}
                warning={warningText}
                message={messageText}
                latest={d.liveHm}
              />
            </section>
          </>
        ) : null}
      </div>

      <div className="sticky bottom-0 mt-auto flex flex-col gap-2 border-t border-line bg-bg px-8 py-4 max-md:px-4 max-md:py-3">
        {error ? (
          <p
            role="alert"
            className="rounded-control border border-st-breakdown/50 bg-st-breakdown/10 px-3 py-2 text-ui text-ink"
          >
            {error}
          </p>
        ) : null}
        {statusLine ? (
          <p aria-live="polite" className="text-dense text-ink-2">
            {statusLine}
          </p>
        ) : null}
        <div className="flex items-center gap-3 max-md:gap-2">
          <Button variant="secondary" size="touch" className="max-md:px-4" disabled={busy} onClick={cancel}>
            <ChevronLeft /> {tr('Kembali|nav')}
          </Button>
          <Button
            size="touch"
            className="min-w-0 flex-1 whitespace-normal leading-tight"
            disabled={!ready || busy}
            onClick={() => void submit()}
          >
            {armed ? <Check /> : <LogOut />}
            {busy ? tr('Menutup shift') : armed ? tr('Ya, HM sudah benar') : tr('Selesai shift')}
          </Button>
        </div>
      </div>
    </div>
  )
}

/** Layar sesudah Shift selesai: ringkasan final (termasuk HM akhir), lalu kembali ke layar masuk unit ini. */
export function ShiftEndDone({
  summary,
  info,
  onContinue,
}: {
  summary: SessionSummary
  info: ShiftInfo
  onContinue: () => void
}) {
  return (
    <main className="flex min-h-dvh flex-col">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-8 max-md:gap-4 max-md:p-4">
        <div className="flex items-center gap-5 max-md:gap-4">
          <span className="flex size-16 shrink-0 items-center justify-center rounded-full bg-st-operating text-bg max-md:size-14">
            <Check className="size-9 max-md:size-8" aria-hidden />
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <h1 className="text-title font-semibold text-ink">{tr('Shift selesai')}</h1>
            <p className="text-section text-ink-2">
              {info.inBreakdown
                ? info.operatorName
                  ? tr(
                      'Terima kasih, {0}. Unit {1} tetap Breakdown sampai diperbaiki.',
                      info.operatorName,
                      info.unitId,
                    )
                  : tr('Unit {0} tetap Breakdown sampai diperbaiki.', info.unitId)
                : info.operatorName
                  ? tr('Terima kasih, {0}. Unit {1} sekarang Standby.', info.operatorName, info.unitId)
                  : tr('Unit {0} sekarang Standby.', info.unitId)}
            </p>
          </div>
        </div>
        <SummaryCard summary={summary} info={info} workSeconds={summary.workSeconds} showHm />
      </div>
      <div className="sticky bottom-0 mt-auto border-t border-line bg-bg px-8 py-4 max-md:px-4 max-md:py-3">
        <div className="mx-auto flex max-w-5xl items-center gap-4 max-md:flex-col max-md:items-stretch max-md:gap-2">
          <p className="flex-1 text-dense text-ink-2">
            {tr('Operator berikutnya masuk dengan nama dan PIN sendiri.')}
          </p>
          <Button size="touch" className="min-w-56 max-md:w-full" onClick={onContinue}>
            {tr('Selesai')}
          </Button>
        </div>
      </div>
    </main>
  )
}
