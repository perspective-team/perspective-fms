'use client'

import {
  AlarmClock,
  Check,
  ClipboardCheck,
  ClipboardList,
  LogOut,
  type LucideIcon,
  MapPin,
  MessageSquare,
  Repeat,
  TriangleAlert,
  Wrench,
  X,
} from 'lucide-react'
import { type ReactNode, useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { LAYER } from './layers'
import { autoCloseMs, type TabletToast, type ToastAction, useTabletToasts } from './toasts'

type Meta = {
  icon: LucideIcon
  label: string
  /** garis kiri toast, token warna */
  stripe: string
  /** kotak ikon: isi token + teks di atasnya */
  chip: string
}

/** Ikon + label + warna per jenis. Selalu tiga-tiganya, tidak pernah warna saja. */
function metaFor(t: Pick<TabletToast, 'kind' | 'detail'>): Meta {
  switch (t.kind) {
    case 'chat':
      return {
        icon: MessageSquare,
        label: tr('Pesan'),
        stripe: 'bg-accent',
        chip: 'bg-accent text-accent-ink',
      }
    case 'breakdown':
      return { icon: Wrench, label: 'Breakdown', stripe: 'bg-st-breakdown', chip: 'bg-st-breakdown text-bg' }
    case 'order_acked':
      return {
        icon: ClipboardCheck,
        label: tr('Perintah'),
        stripe: 'bg-st-operating',
        chip: 'bg-st-operating text-bg',
      }
    case 'order_status':
      return {
        icon: ClipboardList,
        label: tr('Perintah'),
        stripe: 'bg-st-standby',
        chip: 'bg-st-standby text-bg',
      }
    case 'cycle':
      return { icon: Repeat, label: tr('Ritase'), stripe: 'bg-chart-1', chip: 'bg-chart-1 text-bg' }
    case 'zone':
      return t.detail?.restricted
        ? {
            icon: TriangleAlert,
            label: tr('Zona'),
            stripe: 'bg-st-breakdown',
            chip: 'bg-st-breakdown text-bg',
          }
        : { icon: MapPin, label: tr('Zona'), stripe: 'bg-st-delay', chip: 'bg-st-delay text-bg' }
    case 'shift_reminder':
      return {
        icon: AlarmClock,
        label: 'Shift',
        stripe: 'bg-sev-serious',
        chip: 'bg-sev-serious text-bg',
      }
    case 'assignment':
      return {
        icon: ClipboardList,
        label: tr('Penugasan'),
        stripe: 'bg-accent',
        chip: 'bg-accent text-accent-ink',
      }
    case 'sign':
      return { icon: TriangleAlert, label: tr('Rambu'), stripe: 'bg-st-delay', chip: 'bg-st-delay text-bg' }
  }
}

/** Baris rincian di modal: kunci `detail` yang dikenal, urutan sesuai isian. */
const DETAIL_LABEL: Record<string, () => string> = {
  sender: () => tr('Pengirim'),
  time: () => tr('Waktu'),
  category: () => tr('Kerusakan'),
  stage: () => tr('Tahap sekarang'),
  progress: () => tr('Langkah'),
  status: () => 'Status',
  zone: () => tr('Zona'),
  zoneType: () => tr('Jenis area'),
  limit: () => tr('Batas speed'),
  endsAt: () => tr('Shift selesai pukul'),
  fleet: () => 'Fleet',
  loader: () => tr('Alat muat'),
  load: () => tr('Titik muat'),
  dump: () => tr('Titik buang'),
  material: () => tr('Material'),
  task: () => tr('Tugas'),
  note: () => tr('Catatan'),
  sign: () => tr('Rambu'),
  distance: () => tr('Jarak'),
  road: () => tr('Lokasi jalan'),
}

function actionFor(t: TabletToast): { action: ToastAction; label: string; icon: LucideIcon } | null {
  if (t.kind === 'chat') return { action: 'chat', label: tr('Buka Chat'), icon: MessageSquare }
  // breakdown yang sudah selesai tidak punya lembar status lagi
  if (t.kind === 'breakdown' && t.detail?.stageKey !== 'resolved')
    return { action: 'breakdown', label: tr('Buka Status breakdown'), icon: Wrench }
  if (t.kind === 'shift_reminder') return { action: 'shift_end', label: tr('Shift selesai'), icon: LogOut }
  return null
}

/**
 * Semua notifikasi tablet tampil sebagai modal di tengah, satu per satu (antrean di `useTabletToasts`).
 * Pesan dispatcher menunggu Tutup atau Buka Chat; jenis lain tertutup sendiri setelah 5 detik.
 */
export function TabletToaster({
  onAction,
  banner,
}: {
  onAction: (a: ToastAction) => void
  /** banner yang harus diakui (broadcast): tetap di atas, di luar antrean modal */
  banner?: ReactNode
}) {
  const head = useTabletToasts((s) => s.items[0] ?? null)
  const waiting = useTabletToasts((s) => Math.max(0, s.items.length - 1))
  const dismiss = useTabletToasts((s) => s.dismiss)

  return (
    <>
      {banner ? (
        <div
          className={cn(
            'pointer-events-none fixed inset-x-4 top-3 mx-auto flex max-w-[640px] flex-col gap-2',
            LAYER.toastStack,
          )}
        >
          {banner}
        </div>
      ) : null}
      {head ? (
        <ToastModal
          // isi baru dengan id sama = komponen baru (Esc dan fokus ikut isi terbaru)
          key={`${head.id}:${head.at}`}
          t={head}
          waiting={waiting}
          onClose={() => dismiss(head.id)}
          onAction={(a) => {
            dismiss(head.id)
            onAction(a)
          }}
        />
      ) : null}
    </>
  )
}

function ToastModal({
  t,
  waiting,
  onClose,
  onAction,
}: {
  t: TabletToast
  /** notifikasi lain yang menunggu di belakang modal ini */
  waiting: number
  onClose: () => void
  onAction: (a: ToastAction) => void
}) {
  const m = metaFor(t)
  const Icon = m.icon
  const act = actionFor(t)
  const rows = Object.entries(t.detail ?? {}).filter(([k]) => k in DETAIL_LABEL)
  const rit = t.detail?.rit
  const target = t.detail?.target
  // Pesan dispatcher cuma tertutup lewat Tutup atau Buka Chat (MoM 5 Des poin 12): latar tidak bisa diklik
  // dan Esc tidak berlaku, supaya tidak tertutup sentuhan tidak sengaja di kabin yang bergetar.
  // Jenis lain tertutup sendiri setelah 5 detik (timer di store), latar dan Esc boleh menutup.
  const sticky = autoCloseMs(t.kind) === null

  useEffect(() => {
    if (sticky) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, sticky])

  return (
    <div
      className={cn(
        'fixed inset-0 flex items-center justify-center bg-bg/70 p-6 max-md:p-4',
        LAYER.toastModal,
      )}
    >
      {sticky ? null : (
        <button
          type="button"
          tabIndex={-1}
          aria-label={tr('Tutup')}
          onClick={onClose}
          className="absolute inset-0 cursor-default"
        />
      )}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.title}
        className="relative flex max-h-full w-full max-w-[560px] flex-col gap-5 overflow-y-auto rounded-float border border-line bg-surface-1 p-6 shadow-float max-md:gap-4 max-md:p-4"
      >
        <span aria-hidden className={cn('absolute inset-x-0 top-0 h-2', m.stripe)} />
        <div className="mt-2 flex items-center gap-4">
          <span className={cn('flex size-14 shrink-0 items-center justify-center rounded-control', m.chip)}>
            <Icon className="size-7" aria-hidden />
          </span>
          <div className="flex min-w-0 flex-col">
            <span className="text-dense font-medium text-ink-2">{m.label}</span>
            <h2 className="text-title font-semibold text-ink">{t.title}</h2>
          </div>
        </div>

        {rit != null ? (
          <p className="tabular stretch-condensed text-hero font-semibold text-ink">
            {rit}
            {target != null ? <span className="text-title font-medium text-ink-2"> / {target}</span> : null}
          </p>
        ) : null}
        {t.body ? <p className="text-section whitespace-pre-line text-ink">{t.body}</p> : null}

        {rows.length > 0 ? (
          <dl className="flex flex-col divide-y divide-line rounded-control border border-line">
            {rows.map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-4 px-4 py-3">
                <dt className="text-dense text-ink-2">{DETAIL_LABEL[k]?.()}</dt>
                <dd className="tabular text-right text-section font-semibold text-ink">{v}</dd>
              </div>
            ))}
          </dl>
        ) : null}

        {waiting > 0 ? (
          <p className="text-dense text-ink-2 tabular-nums">{tr('{0} notifikasi lain menunggu', waiting)}</p>
        ) : null}
        <div className="flex gap-3 max-md:flex-col-reverse max-md:gap-2">
          {/* pesan dispatcher: OK (sudah dibaca), jenis lain: Tutup */}
          <Button variant="secondary" size="touch" className="max-md:w-full" onClick={onClose}>
            {sticky ? (
              <>
                <Check /> OK
              </>
            ) : (
              <>
                <X /> {tr('Tutup')}
              </>
            )}
          </Button>
          {act ? (
            <Button
              size="touch"
              className="min-w-0 md:flex-1 max-md:w-full"
              onClick={() => onAction(act.action)}
            >
              <act.icon /> {act.label}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
