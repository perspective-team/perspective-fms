'use client'

import type { P2hItem, P2hTemplate } from '@fms/db'
import { fmtHmInput, p2hAction, p2hFindings, parseHm } from '@fms/domain'
import { useQuery } from '@tanstack/react-query'
import { Check, Delete, LogOut, Search, TriangleAlert, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { FullLogo } from '@/components/brand/logo'
import { OperatorAvatar } from '@/components/operators/operator-avatar'
import { DangerChip, P2H_ACTION } from '@/components/p2h/p2h-findings'
import { LanguageSwitch } from '@/components/shell/language-switch'
import { ErrorState, Skeleton } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { confirm } from '@/components/ui/confirm-dialog'
import { RequiredMark } from '@/components/ui/label'
import { ApiError, api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { rosterPhotoUrl } from '@/lib/operator-photo'
import { searchOperators } from '@/lib/operator-search'
import type { P2hTabletApproval } from '@/lib/p2h-approval'
import { unlock } from '@/lib/sound'
import { cn } from '@/lib/utils'
import { HmField } from './hm-field'
import { clearDrafts, readDraft, saveDraft } from './local'
import { flushBeforeClose } from './offline-queue'

type P2hDraft = {
  answers: Record<string, boolean>
  reasons: Record<string, string>
  /** cuma kalau operator mengetik sendiri, selain itu HM sistem yang terbaru */
  hm: string | null
  note: string
}

/** Tanda wajib diisi: bintang merah, dibacakan "wajib" oleh pembaca layar. */
function Required() {
  return <RequiredMark srLabel={tr('wajib')} />
}

/**
 * Keluar dari unit sebelum Mulai kerja (salah pilih nama, ganti operator): konfirmasi lalu POST /api/tablet/logout.
 * Setelah kerja dimulai tombol ini tidak ada, keluar lewat Shift selesai (HM akhir + ringkasan).
 */
export function LeaveUnitButton({ onLeft, className }: { onLeft: () => void; className?: string }) {
  const leave = async () => {
    const ok = await confirm({
      title: tr('Keluar dari unit?'),
      message: tr(
        'Sesi login ditutup dan isian yang belum dikirim hilang. Unit ditahan sampai operator login lagi.',
      ),
      confirmLabel: tr('Keluar dari unit'),
      destructive: true,
      onConfirm: () =>
        flushBeforeClose()
          .then(() => api('/api/tablet/logout', { method: 'POST' }))
          .catch((e: unknown) => {
            toast.error(e instanceof ApiError ? e.message : tr('Gagal keluar. Cek sinyal lalu coba lagi.'))
            throw e
          }),
    })
    if (ok) onLeft()
  }
  return (
    <Button variant="secondary" size="touch" className={className} onClick={() => void leave()}>
      <LogOut aria-hidden /> {tr('Keluar dari unit')}
    </Button>
  )
}

/** Langkah 1: pasangkan tablet ke unit (disimpan di perangkat). */
export function PairScreen({ onPair }: { onPair: (unitId: string) => void }) {
  const units = useQuery({
    queryKey: ['tablet-units'],
    queryFn: () =>
      api<{ id: string; cls: string; model: string; fleetId: string | null }[]>('/api/tablet/units'),
  })
  return (
    <main className="flex min-h-dvh flex-col gap-6 p-8 max-md:gap-4 max-md:p-4">
      <FullLogo className="h-8" />
      <div className="flex flex-col gap-1">
        <LanguageSwitch className="self-end" itemClassName="min-h-16 min-w-20 text-section" />
        <h1 className="text-title font-semibold text-ink">{tr('Pasang tablet ke unit')}</h1>
        <p className="text-section text-ink-2">
          {tr('Pilih unit tempat tablet ini dipasang. Pilihan tersimpan di tablet.')}
        </p>
      </div>
      {units.isPending ? (
        <Skeleton className="h-64" />
      ) : units.isError ? (
        <ErrorState message={units.error.message} onRetry={() => void units.refetch()} />
      ) : (
        <ul className="grid grid-cols-4 gap-3 max-md:grid-cols-2 lg:grid-cols-6">
          {units.data.map((u) => (
            <li key={u.id}>
              <button
                type="button"
                onClick={() => onPair(u.id)}
                className="flex h-20 w-full flex-col items-start justify-center rounded-control border border-line bg-surface-1 px-4 text-left hover:bg-surface-2 active:bg-surface-3 max-md:px-3"
              >
                <span className="stretch-condensed text-kpi font-semibold text-ink">{u.id}</span>
                <span className="text-dense text-ink-2">
                  {u.model}
                  {u.fleetId ? `, ${u.fleetId}` : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}

type RosterOperator = { id: string; name: string; employeeNo: string | null; photoUpdatedAt: string | null }
type Roster = {
  shiftName: string
  crew: string
  /** operator yang dipilih control room untuk unit ini */
  expected: string | null
  operators: (RosterOperator & { isRoster: boolean })[]
  /** operator crew yang sama yang terjadwal di unit lain (kotak cari) */
  others: (RosterOperator & { unitId: string })[]
}

function OperatorButton({
  unitId,
  op,
  sub,
  selected,
  onPick,
}: {
  unitId: string
  op: RosterOperator
  sub: string
  selected: boolean
  onPick: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onPick}
      className={cn(
        'flex h-20 w-full items-center gap-4 rounded-control border px-5 text-left max-md:gap-3 max-md:px-3',
        selected ? 'border-accent-line bg-surface-3' : 'border-line bg-surface-1 hover:bg-surface-2',
      )}
    >
      <OperatorAvatar
        name={op.name}
        src={rosterPhotoUrl(unitId, op.id, op.photoUpdatedAt)}
        className="size-14 text-ui"
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-section font-semibold text-ink">{op.name}</span>
        <span className="truncate text-dense text-ink-2">
          <span className="tabular">
            {tr('NIK')} {op.employeeNo ?? '-'}
          </span>
          , {sub}
        </span>
      </span>
    </button>
  )
}

/** Langkah 2: operator pilih nama dari roster crew yang sedang shift, lalu PIN. */
export function LoginScreen({
  unitId,
  onLogin,
  onUnpair,
}: {
  unitId: string
  onLogin: () => Promise<void>
  onUnpair: () => void
}) {
  const roster = useQuery({
    queryKey: ['tablet-roster', unitId],
    queryFn: () => api<Roster>(`/api/tablet/roster?unit=${unitId}`),
    // control room bisa memilih operator saat layar ini sudah terbuka
    refetchInterval: 30_000,
  })
  // unit tersimpan di tablet sudah tidak ada (mis. profil site diganti): balik ke pilih unit
  const gone = roster.error instanceof ApiError && roster.error.status === 404
  useEffect(() => {
    if (!gone) return
    toast.error(tr('Unit {0} tidak ada lagi di site ini. Pilih unit tablet ini.', unitId))
    onUnpair()
  }, [gone, unitId, onUnpair])
  const [opId, setOpId] = useState<string | null>(null)
  const [opName, setOpName] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const found = useMemo(() => searchOperators(roster.data?.others ?? [], q), [roster.data, q])
  const foundRef = useRef<HTMLUListElement>(null)
  // hasil ada di bawah kotak cari: di tablet tertutup keyboard layar / di bawah lipatan, jadi digulir ke tampilan
  useEffect(() => {
    if (found.length > 0) foundRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [found])

  const pick = (id: string, name: string) => {
    setOpId(id)
    setOpName(name)
    setPin('')
    setError(null)
  }

  const expected = roster.data?.operators.find((o) => o.id === roster.data.expected)
  const expectedId = expected?.id
  const expectedName = expected?.name
  useEffect(() => {
    if (!expectedId || !expectedName) return
    setOpId(expectedId)
    setOpName(expectedName)
    setPin('')
    setError(null)
  }, [expectedId, expectedName])

  async function submit(p = pin) {
    if (!opId || p.length < 4) return
    setBusy(true)
    setError(null)
    void unlock() // klik login = interaksi pertama, aktifkan suara peringatan
    try {
      await api('/api/tablet/login', { method: 'POST', json: { unitId, operatorId: opId, pin: p } })
      await onLogin()
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : tr('Gagal masuk. Coba lagi.')
      setError(msg)
      // sisa percobaan / jeda 30 detik juga sebagai toast supaya langsung terlihat
      if (e instanceof ApiError && (e.code === 'INVALID_PIN' || e.code === 'PIN_COOLDOWN')) toast.error(msg)
      setPin('')
    } finally {
      setBusy(false)
    }
  }

  const press = (d: string) => {
    if (busy) return
    const next = (pin + d).slice(0, 6)
    setPin(next)
    if (next.length === 4) void submit(next)
  }

  return (
    <main className="grid min-h-dvh grid-cols-[1fr_420px] max-md:grid-cols-1">
      <section className="flex flex-col gap-6 p-8 max-md:gap-4 max-md:p-4">
        <div className="flex items-center justify-between">
          <FullLogo className="h-8" />
          <button
            type="button"
            onClick={onUnpair}
            className="text-dense text-ink-2 underline-offset-4 hover:underline"
          >
            {tr('Ganti unit')}
          </button>
        </div>
        <div className="flex flex-col gap-1">
          <p className="stretch-condensed text-hero font-semibold text-ink">{unitId}</p>
          <h1 className="text-title font-semibold text-ink">{tr('Siapa yang mengoperasikan unit ini?')}</h1>
          {roster.data ? (
            <p className="text-section text-ink-2">
              {roster.data.shiftName}, crew {roster.data.crew}
            </p>
          ) : null}
        </div>
        {roster.isPending ? (
          <Skeleton className="h-48" />
        ) : roster.isError ? (
          <ErrorState message={roster.error.message} onRetry={() => void roster.refetch()} />
        ) : (
          <>
            {/* satu nama satu baris, lebar penuh: nama panjang tidak terpotong dan gampang ditekan */}
            <ul className="flex flex-col gap-3">
              {roster.data.operators.map((o) => (
                <li key={o.id}>
                  <OperatorButton
                    unitId={unitId}
                    op={o}
                    sub={
                      o.id === expectedId
                        ? tr('Dipilih control room')
                        : o.isRoster
                          ? tr('Operator unit ini')
                          : tr('Operator cadangan')
                    }
                    selected={opId === o.id}
                    onPick={() => pick(o.id, o.name)}
                  />
                </li>
              ))}
            </ul>
            <div className="flex flex-col gap-2">
              <label htmlFor="other-operator" className="text-section font-semibold text-ink">
                {tr('Operator lain crew ini')}
              </label>
              <p id="other-operator-help" className="text-dense text-ink-2">
                {tr('Untuk operator yang dipindah dari unit lain.')}
              </p>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-ink-3"
                  aria-hidden
                />
                <input
                  id="other-operator"
                  type="search"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={tr('Cari nama operator')}
                  aria-describedby="other-operator-help"
                  autoComplete="off"
                  className="h-14 w-full rounded-control border border-line bg-surface-1 pr-4 pl-12 text-section text-ink placeholder:text-ink-3 [&::-webkit-search-cancel-button]:hidden"
                />
              </div>
              {found.length > 0 ? (
                <ul ref={foundRef} className="flex flex-col gap-3" aria-label={tr('Hasil cari')}>
                  {found.map((o) => (
                    <li key={o.id}>
                      <OperatorButton
                        unitId={unitId}
                        op={o}
                        sub={tr('Terjadwal di {0}', o.unitId)}
                        selected={opId === o.id}
                        onPick={() => pick(o.id, o.name)}
                      />
                    </li>
                  ))}
                </ul>
              ) : q.trim().length >= 2 ? (
                <p className="text-dense text-ink-2" aria-live="polite">
                  {tr('Tidak ada operator crew {0} dengan nama itu.', roster.data.crew)}
                </p>
              ) : null}
            </div>
          </>
        )}
      </section>

      <section
        aria-label="PIN"
        className="flex flex-col justify-center gap-5 border-l border-line bg-surface-1 p-8 max-md:justify-start max-md:border-t max-md:border-l-0 max-md:p-4"
      >
        <p className="text-section font-semibold text-ink">
          {opId ? tr('Masukkan PIN {0}', opName ?? '') : tr('Pilih nama dulu')}
        </p>
        <div className="flex gap-3" aria-live="polite">
          {[0, 1, 2, 3].map((i) => (
            <span
              key={i}
              className={cn(
                'size-5 rounded-full border-2',
                i < pin.length ? 'border-accent-line bg-accent' : 'border-line',
              )}
            />
          ))}
        </div>
        {error ? (
          <p className="rounded-control border border-st-breakdown/50 bg-st-breakdown/10 px-3 py-2 text-ui text-ink">
            {error}
          </p>
        ) : null}
        <div className="grid grid-cols-3 gap-3">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button
              key={d}
              type="button"
              disabled={!opId || busy}
              onClick={() => press(d)}
              className="h-16 rounded-control border border-line bg-surface-2 text-kpi font-semibold text-ink active:bg-surface-3 disabled:opacity-40"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            aria-label={tr('Hapus semua')}
            disabled={!opId}
            onClick={() => setPin('')}
            className="flex h-16 items-center justify-center rounded-control border border-line text-ink-2 disabled:opacity-40"
          >
            <X className="size-6" />
          </button>
          <button
            type="button"
            disabled={!opId || busy}
            onClick={() => press('0')}
            className="h-16 rounded-control border border-line bg-surface-2 text-kpi font-semibold text-ink active:bg-surface-3 disabled:opacity-40"
          >
            0
          </button>
          <button
            type="button"
            aria-label={tr('Hapus satu angka')}
            disabled={!opId}
            onClick={() => setPin(pin.slice(0, -1))}
            className="flex h-16 items-center justify-center rounded-control border border-line text-ink-2 disabled:opacity-40"
          >
            <Delete className="size-6" />
          </button>
        </div>
        <p className="text-label text-ink-3">{tr('PIN demo: 1234')}</p>
      </section>
    </main>
  )
}

/**
 * Langkah 3: P2H dari template kelas unit (seksi dan poin dari DB) dan HM awal, lalu "Kirim P2H". Lolos =
 * Standby S06 (siap); kerja dimulai dari tombol Mulai kerja di kartu Arahan penugasan.
 * Tiap poin dijawab aman (centang) atau tidak aman (X). Poin X wajib diberi alasan.
 * Poin X berkode stop: tidak bisa mulai kerja, P2H tetap dikirim dan server melaporkan unit breakdown.
 * Poin X berkode lain: P2H lolos, poinnya dicatat untuk diperbaiki sesuai tenggat kodenya.
 * Template null (alat diam tanpa formulir): cuma HM awal.
 */
export function P2hScreen({
  unitId,
  sessionId,
  template: templateProp,
  lastHm,
  prevHm,
  liveHm,
  rejection,
  onDone,
  onLeave,
  onSessionEnded,
}: {
  unitId: string
  sessionId: number
  template: P2hTemplate | null
  /** HM menurut sistem (HM terakhir unit atau telemetri, yang lebih besar): isian awal kolom HM */
  lastHm: number | null
  /** HM terakhir tercatat dari sesi lain: batas bawah HM awal (aturan server) */
  prevHm: number | null
  /** HM unit dari telemetri, untuk tombol "Pakai HM terakhir" */
  liveHm: number | null
  /** P2H sebelumnya di sesi ini ditolak control room */
  rejection: P2hTabletApproval | null
  /** `breakdown`: ada poin X, unit sudah dilaporkan breakdown */
  onDone: (r: { breakdown: boolean }) => void | Promise<void>
  /** sudah keluar dari unit (sesi ditutup) */
  onLeave: () => void
  /** sesi ditutup dari luar, mis. operator diganti control room */
  onSessionEnded: () => void
}) {
  // isian yang belum dikirim bertahan di tablet sesudah halaman dimuat ulang
  const [draft] = useState(() => readDraft<P2hDraft>('p2h', sessionId))
  const [answers, setAnswers] = useState<Record<string, boolean>>(() => {
    // poin yang sudah tidak ada di formulir tidak ikut
    const keys = new Set((templateProp?.items ?? []).map((i) => i.key))
    return Object.fromEntries(Object.entries(draft?.answers ?? {}).filter(([k]) => keys.has(k)))
  })
  const [reasons, setReasons] = useState<Record<string, string>>(draft?.reasons ?? {})
  // HM awal terisi otomatis dengan HM sistem, operator cukup mengganti kalau HM meter berbeda (Abel 16 Des)
  const [hmText, setHmText] = useState(() => draft?.hm ?? (lastHm != null ? fmtHmInput(lastHm) : ''))
  const [hmTouched, setHmTouched] = useState(draft?.hm != null)
  // catatan bebas, opsional: hal yang tidak masuk poin mana pun (bunyi aneh, kondisi jalan, cuaca)
  const [note, setNote] = useState(draft?.note ?? '')
  useEffect(() => {
    const d: P2hDraft = { answers, reasons, hm: hmTouched ? hmText : null, note }
    saveDraft('p2h', sessionId, d)
  }, [sessionId, answers, reasons, hmTouched, hmText, note])
  useEffect(() => {
    if (!hmTouched && lastHm != null) setHmText(fmtHmInput(lastHm))
  }, [lastHm, hmTouched])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // template dipegang dari render pertama: setelah kirim, state server sudah tidak membawa template
  const [template] = useState(templateProp)
  const items = template?.items ?? []
  const codes = template?.dangerCodes ?? {}
  const sections = useMemo(() => {
    const out: { code: string; title: string; items: P2hItem[] }[] = []
    for (const i of template?.items ?? []) {
      const code = i.sectionCode ?? '-'
      const last = out.at(-1)
      if (last?.code === code) last.items.push(i)
      else out.push({ code, title: i.sectionTitle ?? '', items: [i] })
    }
    return out
  }, [template])
  const usedCodes = [...new Set(items.map((i) => i.dangerCode))].sort()
  const unanswered = items.filter((i) => answers[i.key] === undefined).length
  const xKeys = items.filter((i) => answers[i.key] === false).map((i) => i.key)
  const findings = p2hFindings(items, answers, codes)
  const noReason = xKeys.filter((k) => !reasons[k]?.trim()).length
  const hm = parseHm(hmText)
  const hmInvalid = hmText.trim() !== '' && hm === null
  // dicek live saat mengetik, server tetap menolak juga
  const hmTooLow = hm !== null && prevHm != null && hm < prevHm
  const ready = unanswered === 0 && noReason === 0 && hm !== null && !hmTooLow

  const answer = (key: string, v: boolean) =>
    setAnswers((a) => {
      const next = { ...a }
      // tekan tombol yang sama lagi = batal pilih
      if (a[key] === v) delete next[key]
      else next[key] = v
      return next
    })

  async function submit() {
    if (!ready) return
    setBusy(true)
    setError(null)
    try {
      const sentReasons = Object.fromEntries(xKeys.map((k) => [k, reasons[k]?.trim() ?? '']))
      const r = await api<{ ok: boolean; warnings: string[]; breakdownId: number | null }>(
        '/api/tablet/p2h',
        {
          method: 'POST',
          json: { items: answers, reasons: sentReasons, hm, note: note.trim() || undefined },
        },
      )
      clearDrafts()
      if (r.ok && r.warnings.length > 0) {
        toast.warning(tr('P2H lolos dengan {0} poin yang harus diperbaiki.', String(r.warnings.length)))
      }
      await onDone({ breakdown: !r.ok })
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onSessionEnded()
      setError(e instanceof ApiError ? e.message : tr('P2H gagal disimpan, coba lagi'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="flex min-h-dvh flex-col">
      <div className="flex flex-col gap-6 p-8 max-md:gap-4 max-md:p-4">
        <div className="flex items-start gap-4 max-md:flex-col max-md:gap-3">
          <div className="flex flex-1 flex-col gap-1">
            <h1 className="text-title font-semibold text-ink">P2H {unitId}</h1>
            <p className="text-section text-ink-2">
              {tr(
                'Cek unit sebelum jalan. Pilih centang kalau aman, X kalau tidak aman dan tulis alasannya. Lalu isi HM awal.',
              )}
            </p>
          </div>
          <LeaveUnitButton onLeft={onLeave} className="shrink-0" />
        </div>

        {rejection ? (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-control border-2 border-st-breakdown bg-st-breakdown/10 px-5 py-4 text-section text-ink max-md:px-3"
          >
            <TriangleAlert className="mt-0.5 size-6 shrink-0 text-st-breakdown" aria-hidden />
            <p>
              <span className="block font-semibold">
                {tr('P2H ditolak {0}. Cek unit lagi lalu isi ulang.', rejection.decidedByName ?? '')}
              </span>
              {tr('Alasan: {0}', rejection.rejectReason ?? '-')}
            </p>
          </div>
        ) : null}

        {template ? (
          <section aria-labelledby="p2h-codes" className="flex flex-col gap-2">
            {/* judul form klien (data) apa adanya, termasuk di mode Inggris */}
            <h2 id="p2h-codes" className="text-section font-semibold text-ink">
              {[template.docNo, template.revision ? `rev ${template.revision}` : null]
                .filter(Boolean)
                .join(' ') || tr('Kode bahaya')}
              <span className="ml-2 font-normal text-ink-2">{tr(template.title)}</span>
            </h2>
            <ul className="flex flex-wrap gap-x-6 gap-y-2">
              {usedCodes.map((c) => {
                const action = p2hAction(codes, c)
                return (
                  <li key={c} className="flex items-center gap-2 text-dense text-ink-2">
                    <DangerChip code={c} action={action} />
                    {P2H_ACTION[action].long}
                  </li>
                )
              })}
            </ul>
          </section>
        ) : (
          <p className="rounded-control border border-line bg-surface-1 px-4 py-3 text-section text-ink-2">
            {tr('Unit ini tidak punya formulir P2H (alat diam). Cukup isi HM awal.')}
          </p>
        )}

        {sections.map((s) => {
          const n = s.items.filter((i) => answers[i.key] !== undefined).length
          return (
            <section key={s.code} aria-labelledby={`p2h-${s.code}`} className="flex flex-col gap-3">
              <div className="flex items-baseline justify-between gap-3">
                <h2 id={`p2h-${s.code}`} className="text-section font-semibold text-ink">
                  {s.code}. {tr(s.title)}
                  <Required />
                </h2>
                <span className="tabular text-section text-ink-2">
                  {n}/{s.items.length}
                </span>
              </div>
              {/* items-start: kartu tetangga poin X (yang memanjang karena kolom alasan) tidak ikut melar */}
              <ul className="grid grid-cols-2 items-start gap-3 max-md:grid-cols-1">
                {s.items.map((i) => {
                  const v = answers[i.key]
                  const reasonMissing = v === false && !reasons[i.key]?.trim()
                  return (
                    <li
                      key={i.key}
                      className={cn(
                        'flex flex-col gap-3 rounded-control border px-5 py-3 max-md:px-3',
                        v === true
                          ? 'border-st-operating bg-st-operating/10'
                          : v === false
                            ? 'border-st-breakdown bg-st-breakdown/10'
                            : 'border-line bg-surface-1',
                      )}
                    >
                      <div className="flex items-center gap-4">
                        <div className="flex flex-1 flex-col items-start gap-1.5">
                          {/* label poin = data template; checklist bka punya terjemahan, form klien tampil apa adanya */}
                          <span id={`p2h-l-${i.key}`} className="text-section text-ink">
                            {tr(i.label)}
                          </span>
                          <DangerChip code={i.dangerCode} action={p2hAction(codes, i.dangerCode)} />
                        </div>
                        <fieldset aria-labelledby={`p2h-l-${i.key}`} className="flex shrink-0 gap-2">
                          <button
                            type="button"
                            aria-pressed={v === true}
                            aria-label={tr('Aman')}
                            onClick={() => answer(i.key, true)}
                            className={cn(
                              'flex size-12 items-center justify-center rounded-control border-2',
                              v === true
                                ? 'border-st-operating bg-st-operating text-bg'
                                : 'border-line text-ink-2 hover:bg-surface-2',
                            )}
                          >
                            <Check className="size-6" />
                          </button>
                          <button
                            type="button"
                            aria-pressed={v === false}
                            aria-label={tr('Tidak aman')}
                            onClick={() => answer(i.key, false)}
                            className={cn(
                              'flex size-12 items-center justify-center rounded-control border-2',
                              v === false
                                ? 'border-st-breakdown bg-st-breakdown text-bg'
                                : 'border-line text-ink-2 hover:bg-surface-2',
                            )}
                          >
                            <X className="size-6" />
                          </button>
                        </fieldset>
                      </div>
                      {v === false ? (
                        <input
                          // biome-ignore lint/a11y/noAutofocus: X baru ditekan, operator langsung menulis alasan
                          autoFocus
                          autoComplete="off"
                          maxLength={200}
                          value={reasons[i.key] ?? ''}
                          onChange={(e) => setReasons((r) => ({ ...r, [i.key]: e.target.value }))}
                          aria-label={tr('Alasan tidak aman: {0}', tr(i.label))}
                          aria-invalid={reasonMissing}
                          aria-required
                          placeholder={tr('Alasan tidak aman, contoh: hose bocor di sisi kiri')}
                          className="h-12 w-full scroll-mb-32 rounded-control border border-st-breakdown/60 bg-surface-1 px-4 text-section text-ink placeholder:text-ink-3 focus:border-st-breakdown focus:outline-none"
                        />
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}

        <section aria-labelledby="p2h-hm-title" className="flex flex-col gap-3">
          <h2 id="p2h-hm-title" className="text-section font-semibold text-ink">
            {tr('HM awal (jam)')}
            <Required />
          </h2>
          <HmField
            id="p2h-hm"
            label={tr('HM sekarang di HM meter unit')}
            refLabel={tr('HM terakhir tercatat')}
            refValue={prevHm}
            refHint={
              prevHm != null
                ? tr('HM awal harus sama atau lebih besar dari angka ini.')
                : tr('Belum ada catatan HM untuk unit ini.')
            }
            hint={tr('Terisi dari HM sistem, ganti kalau angka di HM meter berbeda.')}
            value={hmText}
            onChange={(text) => {
              setHmTouched(true)
              setHmText(text)
            }}
            error={
              hmInvalid
                ? tr('Desimal pakai koma, maksimal 1 angka di belakang koma, contoh 12345,6')
                : hmTooLow && prevHm != null
                  ? tr(
                      'HM {0} lebih kecil dari HM terakhir {1}. Cek lagi angka di HM meter.',
                      fmtHmInput(hm ?? 0),
                      fmtHmInput(prevHm),
                    )
                  : null
            }
            message={
              hm !== null && lastHm != null && hm === lastHm
                ? tr('Sama dengan HM sistem. Ganti kalau angka di HM meter berbeda.')
                : hm !== null && prevHm != null
                  ? tr('Naik {0} jam dari HM terakhir.', fmtHmInput(Math.round((hm - prevHm) * 10) / 10))
                  : tr('Baca angka di HM meter unit.')
            }
            latest={liveHm}
          />
        </section>

        <section aria-labelledby="p2h-note-title" className="flex flex-col gap-3">
          <h2 id="p2h-note-title" className="text-section font-semibold text-ink">
            {tr('Catatan')}
          </h2>
          <p className="text-dense text-ink-2">
            {tr(
              'Opsional. Hal yang tidak masuk poin mana pun, misalnya bunyi aneh, kondisi jalan, atau cuaca.',
            )}
          </p>
          <textarea
            id="p2h-note"
            aria-label={tr('Catatan')}
            value={note}
            maxLength={300}
            rows={3}
            onChange={(e) => setNote(e.target.value)}
            placeholder={tr('Tulis catatan di sini')}
            className="min-h-24 w-full rounded-control border border-line bg-surface-2 px-4 py-3 text-ui text-ink placeholder:text-ink-3 focus-visible:border-accent-line focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-line"
          />
        </section>
      </div>

      <div className="sticky bottom-0 mt-auto flex flex-col gap-2 border-t border-line bg-bg px-8 py-4 max-md:px-4 max-md:py-3">
        {error ? (
          <p className="rounded-control border border-st-breakdown/50 bg-st-breakdown/10 px-3 py-2 text-ui text-ink">
            {error}
          </p>
        ) : null}
        {/* yang masih kurang ditulis di sini, bukan di tombol, supaya teks tombol pendek di layar HP */}
        <p aria-live="polite" className="text-dense text-ink-2">
          {unanswered > 0
            ? tr('{0} poin belum dijawab.', String(unanswered))
            : noReason > 0
              ? tr('Tulis alasan {0} poin X.', String(noReason))
              : hm === null
                ? tr('Isi HM awal dulu.')
                : hmTooLow
                  ? tr('HM awal lebih kecil dari HM terakhir.')
                  : findings.stop.length > 0
                    ? tr(
                        'Ada {0} poin X: unit tidak boleh mulai kerja. P2H tetap dikirim dan unit masuk breakdown supaya dispatcher bisa cari pengganti.',
                        String(findings.stop.length),
                      )
                    : findings.warn.length > 0
                      ? tr(
                          'Ada {0} poin X yang boleh jalan dulu. Unit boleh mulai kerja, poinnya dicatat dan harus diperbaiki sesuai tenggat kodenya.',
                          String(findings.warn.length),
                        )
                      : tr('Semua aman, siap mulai kerja.')}
        </p>
        <div className="flex items-center gap-3 max-md:gap-2">
          {/* poin yang sudah dijawab (termasuk X) tidak ditimpa */}
          {items.length > 0 ? (
            <Button
              variant="secondary"
              size="touch"
              className="max-md:px-3"
              disabled={unanswered === 0}
              onClick={() =>
                setAnswers((a) => ({ ...Object.fromEntries(items.map((i) => [i.key, true])), ...a }))
              }
            >
              {unanswered === items.length ? tr('Semua aman') : tr('Sisanya aman')}
            </Button>
          ) : null}
          <Button
            size="touch"
            variant={findings.stop.length > 0 ? 'destructive' : 'default'}
            className="min-w-0 flex-1 whitespace-normal leading-tight"
            disabled={!ready || busy}
            onClick={() => void submit()}
          >
            {findings.stop.length > 0 ? tr('Kirim P2H dan lapor breakdown') : tr('Kirim P2H')}
          </Button>
        </div>
      </div>
    </main>
  )
}
