'use client'

import {
  BROADCAST_MS,
  fmtDistance,
  fmtNumber,
  fmtTime,
  fmtTimeSec,
  type RouteStep,
  shiftOverdue,
  shiftReminderDue,
} from '@fms/domain'
import { lineSlice, point, length as turfLength } from '@turf/turf'
import type { FeatureCollection } from 'geojson'
import {
  Check,
  ChevronLeft,
  CircleCheck,
  Maximize,
  Menu as MenuIcon,
  MessageSquare,
  Moon,
  Navigation,
  PackageCheck,
  PackageOpen,
  Pin,
  QrCode,
  Repeat,
  Search,
  Sun,
  TriangleAlert,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { SiteMetaLite } from '@/components/map/style'
import { OperatorAvatar } from '@/components/operators/operator-avatar'
import { LanguageSwitch } from '@/components/shell/language-switch'
import { Button } from '@/components/ui/button'
import { ApiError, api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { siteNow, useLive } from '@/lib/live/store'
import { tabletPhotoUrl } from '@/lib/operator-photo'
import { orderText } from '@/lib/orders'
import type { SignCollection } from '@/lib/queries'
import { useRequestsFailing } from '@/lib/query-client'
import { siteKey } from '@/lib/site-path'
import { audioUnlocked, play, unlock } from '@/lib/sound'
import { ACTIVITY_LABEL, STATUS_DOT, STATUS_LABEL } from '@/lib/status'
import { cn } from '@/lib/utils'
import { AssignmentModal, AssignmentPanel } from './assignment-card'
import { showAssignmentCard } from './assignment-view'
import { markDispatcherRead, useSendMessage } from './chat-send'
import {
  DELAY_CODES,
  IDLE_GROUPS,
  type IdleGroup,
  idleLabel,
  type ReasonOption,
  reasonStatus,
  STANDBY_CODES,
  searchReasons,
  selectableReasons,
} from './event-report'
import { useGuidance } from './guidance'
import { GuidanceCard } from './guidance-card'
import { LAYER } from './layers'
import { sendOrQueue, useQueue } from './offline-queue'
import { QueueBar, QueueList } from './offline-queue-view'
import { OtherUnitCard } from './other-unit-card'
import { P2hQr, P2hWaiting } from './p2h-approval'
import { LeaveUnitButton } from './setup-screens'
import { ShiftEndButton, ShiftEndConfirm, type ShiftEndResult, ShiftEndSheet } from './shift-end'
import { useLimitAlerts, useSignAlerts } from './sign-alerts'
import { isOverspeed, liveMe, useTablet } from './store'
import { TabletMap } from './tablet-map'
import { TabletToaster } from './tablet-toaster'
import { useTabletToasts } from './toasts'
import type { TabletMessage, TabletState } from './types'

export const BD_STEPS: { key: string; label: string }[] = localized(
  localized(
    localized([
      { key: 'reported', label: 'Terkirim' },
      { key: 'acknowledged', label: 'Diterima control room' },
      { key: 'mechanic_dispatched', label: 'Mekanik berangkat' },
      { key: 'in_repair', label: 'Dalam perbaikan' },
      { key: 'resolved', label: 'Selesai' },
    ]),
  ),
)

/**
 * Breakdown dari tablet tanpa kategori (keputusan 11 Nov, docs/14 T-3): disimpan sebagai "Lainnya" dengan tulisan
 * operator, mekanik/dispatcher memilih kategori aslinya di papan Breakdown.
 */
const BD_OTHER = 'B09'

/** referensi tetap: unit tanpa rute arahan (hindari hitung ulang posisi di rute tiap render) */
const NO_STEPS: RouteStep[] = []

function useClock(ms = 1000) {
  const [, set] = useState(0)
  useEffect(() => {
    const t = setInterval(() => set((n) => n + 1), ms)
    return () => clearInterval(t)
  }, [ms])
  return siteNow()
}

/** Jam bar atas: cuma elemen ini yang render tiap detik, bukan seluruh layar tablet (#38). */
function TabletClock() {
  return <span className="tabular ml-auto text-section font-semibold text-ink">{fmtTimeSec(useClock())}</span>
}

const REMINDED_KEY = 'fms.tablet.reminded'

/** Sesi yang sudah diingatkan di tab ini (sessionStorage). Penyimpanan tidak tersedia: anggap belum. */
function readReminded(): string[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(siteKey(REMINDED_KEY)) ?? '[]') as unknown
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}
function markReminded(key: string) {
  try {
    sessionStorage.setItem(siteKey(REMINDED_KEY), JSON.stringify([...readReminded(), key].slice(-20)))
  } catch {
    // penyimpanan tidak tersedia: pengingat bisa muncul lagi setelah halaman dimuat ulang
  }
}

/** Toast pengingat SHIFT_REMINDER_MIN sebelum jam selesai shift, sekali per sesi (unit + jam login). */
function useShiftReminder({ sessionKey, endsAt, now }: { sessionKey: string; endsAt: string; now: Date }) {
  // tunggu jam site dari server: sebelum itu `siteNow()` masih jam perangkat (bisa beda jauh kalau jam simulasi dipercepat)
  const clockReady = useLive((s) => s.clock !== null)
  const due = clockReady && shiftReminderDue(new Date(endsAt), now)
  const nowRef = useRef(now)
  nowRef.current = now
  useEffect(() => {
    if (!due || readReminded().includes(sessionKey)) return
    markReminded(sessionKey)
    const left = Math.ceil((new Date(endsAt).getTime() - nowRef.current.getTime()) / 60_000)
    useTabletToasts.getState().push({
      id: `shift-reminder-${sessionKey}`,
      kind: 'shift_reminder',
      title: left > 0 ? tr('Shift selesai {0} mnt lagi', left) : tr('Jam shift sudah selesai'),
      body: tr('Tekan Shift selesai lalu isi HM akhir sebelum turun dari unit.'),
      at: Date.now(),
      detail: { endsAt: fmtTime(endsAt) },
    })
    play('message')
  }, [due, sessionKey, endsAt])
}

/** Kartu penugasan tetap kecil sebentar setelah Mulai kerja, sambil menunggu status Operasi datang lewat SSE. */
const START_GRACE_MS = 15_000

/**
 * Tombol Mulai kerja: dikunci selama request; sukses = kartu langsung mengecil (`startedLocally`) sampai status
 * unit bukan Standby lagi atau 15 detik lewat; gagal = toast pesan server.
 */
function useStartWork({ st, refresh }: { st: string | undefined; refresh: () => void }) {
  const [busy, setBusy] = useState(false)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  useEffect(() => {
    if (startedAt !== null && st !== undefined && st !== 'standby') setStartedAt(null)
  }, [st, startedAt])
  useEffect(() => {
    if (startedAt === null) return
    const t = setTimeout(() => setStartedAt(null), START_GRACE_MS)
    return () => clearTimeout(t)
  }, [startedAt])
  const run = async () => {
    if (busy) return
    setBusy(true)
    try {
      await api('/api/tablet/start-work', { method: 'POST' })
      setStartedAt(Date.now())
      refresh()
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : tr('Mulai kerja belum terkirim, coba lagi'))
    } finally {
      setBusy(false)
    }
  }
  return { busy, run: () => void run(), startedLocally: startedAt !== null }
}

export function TabletMain({
  state,
  meta,
  geofences,
  roads,
  signs,
  theme,
  onToggleTheme,
  refresh,
  onShiftDone,
  onLeave,
}: {
  state: TabletState
  meta: SiteMetaLite
  geofences: FeatureCollection | null
  /** ruas jalan dari DB (null = file statis di style) */
  roads: FeatureCollection | null
  /** rambu dari Site Editor (toast 200 m sebelum rambu di rute) */
  signs: SignCollection | null
  theme: 'light' | 'dark'
  onToggleTheme: () => void
  refresh: () => void
  /** shift ditutup (atau sesi ternyata sudah tertutup: `null`) */
  onShiftDone: (r: ShiftEndResult) => void
  /** keluar dari unit sebelum Mulai kerja (sesi sudah ditutup) */
  onLeave: () => void
}) {
  const unitId = state.unit?.id ?? ''
  // `me` = terakhir diketahui (status, muatan); `lm` cuma selama tersambung (speed, posisi, batas)
  const me = useTablet((s) => s.me)
  const lm = useTablet(liveMe)
  const downSince = useTablet((s) => s.downSince)
  const rit = useTablet((s) => s.rit)
  const overlay = useTablet((s) => s.overlay)
  const setOverlay = useTablet((s) => s.setOverlay)
  const messages = useTablet((s) => s.messages)
  const breakdown = useTablet((s) => s.breakdown)
  const streaming = useTablet((s) => s.connected)
  const connected = !useRequestsFailing() && streaming
  // jam shift, pengingat, "Lewat n mnt" cukup per 30 detik; jam detik ada di TabletClock
  const now = useClock(30_000)
  const broadcast = usePendingBroadcast()
  const [courseUp, setCourseUp] = useState(true)
  /** unit lain yang dipencet di peta (kartu info + kamera ikut unit itu) */
  const [picked, setPicked] = useState<string | null>(null)
  // Shift selesai: modal konfirmasi dulu, baru lembar ringkasan
  const [shiftEnd, setShiftEnd] = useState<'confirm' | 'form' | null>(null)
  const endsAt = state.shift.endsAt
  const late = shiftOverdue(new Date(endsAt), now)
  useShiftReminder({ sessionKey: `${unitId}:${state.session.loginAt}`, endsAt, now })

  const loaded = me?.ld ?? false
  const activeBd = breakdown && breakdown.status !== 'resolved' ? breakdown : null
  const isHauler = state.session.unitKind === 'hauler'
  // perintah ikuti rute dari control room lebih diutamakan daripada rute fleet
  const orderRoute = state.orderRoute
  const route = orderRoute
    ? orderRoute.geom
    : state.fleet
      ? loaded
        ? state.fleet.haul
        : state.fleet.ret
      : null
  const destination = orderRoute
    ? (orderRoute.destName ?? orderRoute.name)
    : state.fleet
      ? loaded
        ? state.fleet.dumpName
        : state.fleet.loadName
      : null
  // trip baru (muat/kosong berganti, perintah rute baru) = rambu boleh diumumkan lagi
  const routeKey = orderRoute
    ? `order-${orderRoute.orderId}`
    : `${state.fleet?.id ?? 'none'}-${loaded ? 'haul' : 'ret'}`
  useSignAlerts({ route, routeKey, me: lm, signs })
  useLimitAlerts({ route, routeKey, me: lm, roads, geofences })
  // unit rusak tidak dipandu (kartu arah, suara, dan blok Menuju disembunyikan)
  const broken = me?.st === 'breakdown' || activeBd !== null
  // pemandu arah: truk di rute fleet, atau unit apa pun dengan perintah ikuti rute (S6)
  const steps = broken
    ? NO_STEPS
    : orderRoute
      ? orderRoute.steps
      : isHauler && state.fleet
        ? loaded
          ? state.fleet.haulSteps
          : state.fleet.retSteps
        : NO_STEPS
  const guidance = useGuidance({ steps, route, routeKey, me: lm, dest: destination })
  const remainingM = useMemo(() => {
    if (!route || !lm || route.coordinates.length < 2) return null
    try {
      const end = route.coordinates[route.coordinates.length - 1] as [number, number]
      const sliced = lineSlice(point([lm.lon, lm.lat]), point(end), {
        type: 'Feature',
        geometry: route,
        properties: {},
      })
      return turfLength(sliced, { units: 'kilometers' }) * 1000
    } catch {
      return null
    }
  }, [route, lm])
  const etaMin = remainingM != null ? (remainingM / 1000 / Math.max(15, lm?.spd ?? 0)) * 60 : null
  const target = state.fleet?.calibration.ritase_per_truck_per_shift
  const unread = messages.filter((m) => m.senderKind === 'dispatcher' && !m.readAt).length
  const limit = lm?.lim ?? null
  const over = isOverspeed(lm)
  const restricted = useTablet((s) => (s.connected ? s.restricted : null))
  const pendingOrders = useTablet((s) => s.orders.length)
  const start = useStartWork({ st: me?.st, refresh })
  const cardShown = showAssignmentCard({
    st: me?.st,
    rs: me?.rs,
    pendingOrders,
    startedLocally: start.startedLocally,
  })
  // sudah pernah Operasi di sesi ini (server saat dimuat, atau terlihat live sejak itu): tombol jadi Lanjut kerja dan
  // Menu tidak lagi menawarkan Keluar dari unit (keluar wajib lewat Shift selesai, HM akhir + ringkasan)
  // cuma perpindahan ke Operasi yang dihitung: status pertama sesudah login bisa sisa simulator sebelum P2H/Standby
  const [workedLive, setWorkedLive] = useState(false)
  const prevSt = useRef(me?.st)
  useEffect(() => {
    if (me?.st === 'operating' && prevSt.current && prevSt.current !== 'operating') setWorkedLive(true)
    prevSt.current = me?.st
  }, [me?.st])
  const workStarted = state.session.workStarted || workedLive || start.startedLocally
  // Arahan penugasan yang bisa dimulai = popup di tengah; tanpa penugasan tetap di panel kanan (tidak ada yang diputuskan)
  const assignModal = cardShown && state.assignment.kind !== 'none'
  // P2H menunggu control room: Mulai kerja belum ada. Begitu disetujui QR-nya langsung tampil, lalu ada di Menu
  const approval = state.p2h.approval
  const waitingP2h = approval?.status === 'pending'
  const approvedP2h = approval?.status === 'approved' ? approval : null
  const wasWaiting = useRef(waitingP2h)
  useEffect(() => {
    if (wasWaiting.current && approval?.status === 'approved') {
      play('order')
      setOverlay('p2h_qr')
    }
    wasWaiting.current = waitingP2h
  }, [waitingP2h, approval?.status, setOverlay])
  const startProps = {
    busy: start.busy,
    resume: workStarted,
    onStart: start.run,
    onReport: () => setOverlay('status'),
  }
  const reasonName = me?.rs ? state.delayCodes.find((c) => c.code === me.rs)?.name : undefined
  const statusText = me ? (reasonName ? `${STATUS_LABEL[me.st]}: ${reasonName}` : STATUS_LABEL[me.st]) : '-'

  // bip overspeed tiap 600 ms selama speed di atas batas
  const overRef = useRef(over)
  overRef.current = over
  useEffect(() => {
    if (!over) return
    play('overspeed')
    const t = setInterval(() => overRef.current && play('overspeed'), 600)
    return () => clearInterval(t)
  }, [over])

  // halaman dimuat ulang dengan sesi tetap: suara (bunyi + suara arahan) dibuka lagi oleh tap pertama di mana saja
  useEffect(() => {
    if (audioUnlocked()) return
    const open = () => void unlock()
    document.addEventListener('pointerdown', open, { once: true })
    return () => document.removeEventListener('pointerdown', open)
  }, [])

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden">
      {/* bingkai merah pelanggaran (overspeed, area terlarang) di atas semua isi (ring inset biasa tertutup
          background anak); penjelasannya di banner atas peta */}
      {over || restricted ? (
        <div
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-0 ring-[10px] ring-st-breakdown ring-inset',
            LAYER.overspeed,
          )}
        />
      ) : null}
      {/* bar atas */}
      <header className="relative flex h-14 shrink-0 items-center gap-4 border-b border-line bg-surface-1 px-4 max-md:gap-2 max-md:px-3">
        <span className="stretch-condensed text-kpi font-semibold text-ink">{unitId}</span>
        {state.operator ? (
          <span className="flex min-w-0 items-center gap-2" data-testid="tablet-operator">
            {/* foto dekoratif: namanya tetap dibaca pembaca layar (di HP cuma disembunyikan secara visual) */}
            <OperatorAvatar
              name={state.operator.name}
              src={tabletPhotoUrl(state.operator.photoUpdatedAt)}
              className="size-9 text-dense max-md:size-7"
            />
            <span className="flex min-w-0 flex-col leading-tight max-md:sr-only">
              <span className="truncate text-section text-ink">{state.operator.name}</span>
              <span className="tabular truncate text-label text-ink-3">
                {tr('NIK')} {state.operator.employeeNo ?? '-'}
              </span>
            </span>
          </span>
        ) : null}
        <span className="text-section text-ink-2 max-md:hidden">{state.shift.name}</span>
        {/* jam di kanan, dekat status koneksi (feedback 14 Nov) */}
        <TabletClock />
        <span className="flex items-center gap-2 text-dense text-ink-2">
          <span
            aria-hidden
            className={cn('size-2.5 rounded-full', connected ? 'bg-st-operating' : 'bg-st-breakdown')}
          />
          <span className="max-md:sr-only">{connected ? tr('Connected') : tr('Terputus')}</span>
        </span>
        {/* HP: Shift selesai tetap di bar atas; tablet: di panel kanan bersama penugasan */}
        <ShiftEndButton
          endsAt={endsAt}
          now={now}
          onClick={() => setShiftEnd('confirm')}
          className="h-11 px-3 text-ui md:hidden"
        />
        <button
          type="button"
          onClick={() => setOverlay('menu')}
          aria-label="Menu"
          className="flex h-11 shrink-0 items-center gap-2 rounded-control border border-line px-4 text-section text-ink max-md:px-3"
        >
          <MenuIcon className="size-5 md:hidden" aria-hidden />
          <span className="max-md:hidden">Menu</span>
        </button>
        {/* sudah lewat jam shift: pita merah tipis di bawah bar atas, operator tetap bisa kerja */}
        {late ? <span aria-hidden className="absolute inset-x-0 -bottom-px h-1 bg-st-breakdown" /> : null}
      </header>
      {downSince ? (
        <p
          role="alert"
          className="flex shrink-0 items-center gap-2 border-b border-st-breakdown bg-st-breakdown/15 px-4 py-2 text-section text-ink max-md:px-3 max-md:text-dense"
        >
          <WifiOff className="size-5 shrink-0" aria-hidden />
          {tr('Koneksi putus sejak {0}. Kecepatan dan posisi tidak live.', fmtTime(downSince))}
        </p>
      ) : null}
      <QueueBar onOpen={() => setOverlay('queue')} />

      <div className="grid min-h-0 flex-1 grid-cols-[1fr_560px] max-md:grid-cols-1 max-md:grid-rows-[minmax(0,1fr)_auto]">
        {/* peta navigasi */}
        <div className="relative min-h-0">
          <TabletMap
            meta={meta}
            theme={theme}
            unitId={unitId}
            geofences={geofences}
            roads={roads}
            signs={signs}
            route={route}
            courseUp={courseUp}
            selectedId={picked}
            onSelect={setPicked}
          />
          {/* banner pelanggaran di atas (unit sendiri digambar di bawah tengah peta, jadi tidak tertutup), tombol
              Ikut arah di bawahnya (pojok kiri atas peta). Kartu arahan ada di panel kanan. */}
          <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-col items-start gap-2">
            {over || restricted ? (
              <ViolationBanner
                overspeed={over && lm && limit != null ? { spd: Math.round(lm.spd), limit } : null}
                zone={restricted?.name ?? null}
              />
            ) : null}
            <button
              type="button"
              onClick={() => setCourseUp(!courseUp)}
              className="pointer-events-auto flex h-12 items-center gap-2 rounded-control border border-line bg-surface-1/95 px-4 text-dense font-medium text-ink shadow-float"
            >
              <Navigation className={cn('size-5', !courseUp && 'text-accent-text')} aria-hidden />
              {courseUp ? tr('Ikut arah') : tr('Utara di atas')}
            </button>
          </div>
          {picked ? (
            <OtherUnitCard
              id={picked}
              myId={unitId}
              delayCodes={state.delayCodes}
              onBack={() => setPicked(null)}
            />
          ) : null}
          {/* di dalam kotak peta: mulai 1024 px lembar cuma menutup peta, di bawah itu tetap satu layar */}
          {overlay === 'chat' ? <ChatSheet state={state} onClose={() => setOverlay(null)} /> : null}
        </div>

        {/* panel kanan */}
        <aside className="flex min-h-0 flex-col divide-y divide-line overflow-y-auto border-l border-line bg-surface-1 max-md:grid max-md:grid-cols-2 max-md:divide-y-0 max-md:border-t max-md:border-l-0">
          {/* pemandu arah paling atas panel (S6 revisi), peta bebas sama sekali. Tablet: arahan + kolom rambu/speed
              sebaris (feedback 14 Nov: dua-duanya lebih besar, tinggi total tetap); HP: arahan lalu speed bertumpuk.
              Saat Arahan penugasan tampil unit ditahan diam, jadi blok ini (dan Menuju) disembunyikan supaya kartu +
              tombolnya muat di panel kanan (1280x800) dan peta HP tetap kelihatan. */}
          <div className={cn('flex max-md:col-span-2 max-md:flex-col', cardShown && 'hidden')}>
            {guidance ? (
              <GuidanceCard
                g={guidance}
                dest={destination}
                className="flex-1 max-md:border-b max-md:border-b-line"
              />
            ) : null}
            <div
              className={cn(
                'flex items-center max-md:gap-4 max-md:border-b max-md:border-line max-md:px-4 max-md:py-2',
                guidance
                  ? 'shrink-0 flex-col justify-center gap-1 border-l border-line px-4 py-1.5 max-md:flex-row max-md:justify-start max-md:border-l-0'
                  : 'flex-1 gap-5 px-5 py-2',
              )}
            >
              <div
                role="img"
                aria-label={limit != null ? tr('Batas {0} km/jam', limit) : tr('Batas tidak diketahui')}
                className={cn(
                  'flex shrink-0 items-center justify-center rounded-full border-sign-rim bg-sign-face',
                  guidance ? 'size-[4.5rem] border-[7px]' : 'size-24 border-[9px]',
                  'max-md:size-[4.5rem] max-md:border-[7px]',
                )}
                style={{ borderColor: 'var(--sign-rim)', backgroundColor: 'var(--sign-face)' }}
              >
                <span
                  className="stretch-condensed tabular text-kpi font-bold"
                  style={{ color: 'var(--sign-ink)' }}
                >
                  {limit ?? '-'}
                </span>
              </div>
              <div
                className={cn(
                  'flex',
                  guidance
                    ? 'items-baseline gap-1.5'
                    : 'flex-col max-md:flex-row max-md:items-baseline max-md:gap-2',
                )}
              >
                <span
                  data-testid="tablet-speed"
                  className={cn(
                    'stretch-condensed tabular font-bold',
                    guidance ? 'text-hero leading-none' : 'text-speed max-md:text-hero',
                    over ? 'animate-pulse text-st-breakdown' : 'text-ink',
                  )}
                >
                  {lm ? Math.round(lm.spd) : '-'}
                </span>
                <span className="text-section font-medium text-ink-2">{tr('km/jam')}</span>
              </div>
            </div>
          </div>
          {destination && !broken ? (
            <div
              className={cn(
                'flex items-center gap-4 px-5 py-3 max-md:col-span-2 max-md:gap-3 max-md:border-b max-md:border-line max-md:px-4 max-md:py-2',
                cardShown && 'hidden',
                // truk: blok Menuju sekaligus penanda muatan (docs/14 T-7), tinggi tetap sama supaya panel muat
                isHauler && me && (loaded ? 'bg-accent text-accent-ink' : 'bg-surface-2'),
              )}
            >
              {isHauler && me ? <LoadIcon loaded={loaded} /> : null}
              <div className="flex min-w-0 flex-1 flex-col">
                {/* jarak + ETA sebaris dengan label supaya panel kanan muat penugasan + Shift selesai */}
                <span
                  className={cn('flex items-center gap-1.5 text-dense', isHauler && me ? '' : 'text-ink-2')}
                >
                  {isHauler && me ? (
                    <span
                      role="status"
                      className="text-title leading-tight font-bold tracking-wide uppercase"
                    >
                      {loaded ? tr('Bermuatan') : tr('Kosong')}
                    </span>
                  ) : (
                    <>
                      <Navigation className="size-4 shrink-0" aria-hidden />
                      {tr('Menuju')}
                    </>
                  )}
                  {remainingM != null ? (
                    <span className="tabular ml-auto text-section">
                      {tr(
                        '{0}, {1} mnt',
                        fmtDistance(remainingM),
                        fmtNumber(Math.max(1, Math.round(etaMin ?? 0))),
                      )}
                    </span>
                  ) : null}
                </span>
                <span
                  className={cn(
                    'truncate text-title font-semibold',
                    isHauler && me ? (loaded ? 'text-accent-ink' : 'text-ink') : 'text-ink',
                  )}
                >
                  {isHauler && me ? tr('Menuju {0}', destination) : destination}
                </span>
              </div>
            </div>
          ) : isHauler && me && !broken ? (
            <LoadIndicator
              loaded={loaded}
              material={state.assignment.material?.name ?? null}
              className={cn('max-md:col-span-2', cardShown && 'hidden')}
            />
          ) : null}
          {/* Ritase dan Status berdampingan supaya penugasan + Shift selesai muat di bawahnya */}
          <div className="grid grid-cols-[auto_1fr] divide-x divide-line max-md:col-span-2">
            <div className="flex flex-col px-5 py-3 max-md:px-4 max-md:py-2">
              <span className="flex items-center gap-1.5 text-dense text-ink-2">
                <Repeat className="size-4 shrink-0" aria-hidden />
                {tr('Ritase hari ini')}
              </span>
              {/* besar = operator ini sehari produksi (klien 24 Des); target per shift cuma dibanding angka shift */}
              <span className="tabular text-kpi leading-tight font-semibold whitespace-nowrap text-ink">
                {rit?.operatorDay ?? 0}
              </span>
              <span className="tabular text-dense whitespace-nowrap text-ink-2">
                {target
                  ? tr('Shift ini {0} / {1}', rit?.operatorShift ?? 0, Math.round(target))
                  : tr('Shift ini {0}', rit?.operatorShift ?? 0)}
              </span>
              {isHauler ? (
                <span className="tabular text-dense whitespace-nowrap text-ink-2">
                  {tr('Unit hari ini {0}', rit?.unitDay ?? 0)}
                </span>
              ) : null}
            </div>
            <div className="flex min-w-0 flex-col gap-0.5 px-5 py-3 max-md:gap-0 max-md:px-4 max-md:py-2">
              <span className="flex items-center gap-1.5 text-dense text-ink-2">
                {me ? (
                  <span aria-hidden className={cn('size-2.5 shrink-0 rounded-full', STATUS_DOT[me.st])} />
                ) : null}
                {downSince ? tr('Status terakhir') : 'Status'}
              </span>
              <span className="text-title font-semibold text-ink max-md:text-section">{statusText}</span>
              {lm?.act ? <span className="text-section text-ink-2">{ACTIVITY_LABEL[lm.act]}</span> : null}
              {lm?.loc ? <span className="text-dense text-ink-3">{lm.loc}</span> : null}
            </div>
          </div>
          {/* Arahan penugasan (sebelum Mulai kerja, dengan tombolnya) atau Penugasan aktif + Shift selesai, satu bagian.
              Kartu perintah dan Arahan penugasan tidak pernah tampil bersamaan (perintah harus diakui dulu). */}
          <div className="flex flex-col gap-3 px-5 py-3 max-md:col-span-2 max-md:gap-0 max-md:px-4 max-md:py-2 md:mt-auto">
            {assignModal ? null : (
              <AssignmentPanel
                assignment={state.assignment}
                now={now.toISOString()}
                start={cardShown && !waitingP2h ? startProps : undefined}
              />
            )}
            <ShiftEndButton
              endsAt={endsAt}
              now={now}
              onClick={() => setShiftEnd('confirm')}
              className="w-full max-md:hidden"
            />
          </div>
        </aside>
      </div>

      {/* bar bawah */}
      <footer className="grid h-24 shrink-0 grid-cols-[1fr_2fr] gap-3 border-t border-line bg-surface-1 p-3 max-md:h-20 max-md:gap-2 max-md:p-2 [&>button]:max-md:gap-1.5 [&>button]:max-md:px-2 [&>button]:max-md:text-ui [&>button]:max-md:whitespace-normal">
        {/* Chat di kiri (permintaan klien 24 Des): lembarnya terbuka di atas peta, tepat di atas tombolnya */}
        <Button
          variant="secondary"
          size="touch"
          className="relative h-full"
          onClick={() => setOverlay('chat')}
        >
          <MessageSquare /> Chat
          {unread > 0 ? (
            <span className="tabular absolute top-2 right-3 min-w-7 rounded-full bg-accent px-2 text-section font-semibold text-accent-ink max-md:top-1 max-md:right-1 max-md:min-w-5 max-md:px-1.5 max-md:text-dense max-md:leading-5">
              {unread}
            </span>
          ) : null}
        </Button>
        {/* Laporan Event (docs/14 T-1): satu tombol merah untuk Breakdown + Standby/Delay/Idle. Status sekarang
            cukup di panel kanan (feedback 12 Nov: chip "Sekarang: ..." dihapus) */}
        <Button
          variant="destructive"
          size="touch"
          className="h-full min-w-0 text-title max-md:text-section"
          onClick={() => setOverlay(activeBd ? 'breakdown' : 'status')}
        >
          <Wrench className="size-6 max-md:size-5" aria-hidden />
          {activeBd ? tr('Status breakdown') : tr('Laporan Event')}
        </Button>
      </footer>

      {overlay === 'status' || overlay === 'breakdown' ? (
        <EventSheet
          state={state}
          statusText={statusText}
          workStarted={workStarted}
          onClose={() => setOverlay(null)}
          refresh={refresh}
        />
      ) : null}
      {overlay === 'p2h_qr' && approvedP2h ? (
        <Sheet title={tr('QR P2H')} onClose={() => setOverlay(null)}>
          <P2hQr approval={approvedP2h} unitId={unitId} />
        </Sheet>
      ) : null}
      {overlay === 'queue' ? (
        <Sheet title={tr('Belum terkirim')} onClose={() => setOverlay(null)}>
          <QueueList />
        </Sheet>
      ) : null}
      {/* di bawah lembar yang dibuka dari sini (Lapor kendala, Chat) dan di bawah popup chat/perintah */}
      {waitingP2h && !activeBd && overlay === null && shiftEnd === null ? (
        <P2hWaiting submittedAt={state.p2h.approval?.submittedAt ?? null} className={LAYER.sheet} />
      ) : assignModal && overlay === null && shiftEnd === null ? (
        <AssignmentModal
          assignment={state.assignment}
          now={now.toISOString()}
          start={startProps}
          className={LAYER.sheet}
        />
      ) : null}
      <OrderCard loaders={state.loaders} onAccepted={refresh} />
      <TabletToaster
        quickReplies={state.quickMessages}
        onAction={(a) => {
          if (a === 'shift_end') setShiftEnd('confirm')
          else setOverlay(a)
        }}
      />
      {broadcast.pending ? (
        <BroadcastModal
          // broadcast baru = popup baru, garis waktu mulai dari nol
          key={broadcast.pending.id}
          message={broadcast.pending}
          allClear={broadcast.pending.quickCode === ALL_CLEAR_CODE}
          onAck={() => broadcast.acknowledge(broadcast.pending?.id ?? 0)}
        />
      ) : null}
      {shiftEnd === 'confirm' ? (
        <ShiftEndConfirm onCancel={() => setShiftEnd(null)} onConfirm={() => setShiftEnd('form')} />
      ) : null}
      {shiftEnd === 'form' ? (
        <ShiftEndSheet
          sessionId={state.session.id}
          info={{
            unitId,
            operatorName: state.operator?.name ?? null,
            inBreakdown: !!breakdown && breakdown.status !== 'resolved',
          }}
          onClose={() => setShiftEnd(null)}
          onDone={onShiftDone}
        />
      ) : null}
      {overlay === 'menu' ? (
        <Sheet title="Menu" onClose={() => setOverlay(null)}>
          <LanguageSwitch
            className="mb-3 w-full justify-center"
            itemClassName="min-h-16 flex-1 text-section"
          />
          <div className="grid grid-cols-2 gap-3 max-md:grid-cols-1">
            <Button variant="secondary" size="touch" onClick={onToggleTheme}>
              {theme === 'dark' ? <Sun /> : <Moon />} {theme === 'dark' ? tr('Tema siang') : tr('Tema malam')}
            </Button>
            <Button
              variant="secondary"
              size="touch"
              onClick={() => void document.documentElement.requestFullscreen?.().catch(() => {})}
            >
              <Maximize /> {tr('Layar penuh')}
            </Button>
            {approvedP2h ? (
              <Button variant="secondary" size="touch" onClick={() => setOverlay('p2h_qr')}>
                <QrCode /> {tr('QR P2H')}
              </Button>
            ) : null}
          </div>
          {/* keluar: sebelum Mulai kerja cukup logout; sesudahnya wajib lewat Shift selesai (HM akhir + ringkasan) */}
          <div className="mt-3 flex flex-col gap-2 border-t border-line pt-3">
            {!workStarted ? (
              <LeaveUnitButton onLeft={onLeave} className="w-full" />
            ) : (
              <>
                <ShiftEndButton
                  endsAt={endsAt}
                  now={now}
                  onClick={() => {
                    setOverlay(null)
                    setShiftEnd('confirm')
                  }}
                  className="w-full"
                />
                <p className="text-dense text-ink-2">
                  {tr('Kerja sudah dimulai: keluar dari unit lewat Shift selesai.')}
                </p>
              </>
            )}
          </div>
        </Sheet>
      ) : null}
    </div>
  )
}

/**
 * Banner pelanggaran di atas peta, tampil selama bingkai merah tampil: overspeed (batas dari rambu/zona/ruas) dan/atau
 * area terlarang yang sedang dimasuki. Tidak bisa dipencet (peta di bawahnya tetap bisa disentuh).
 */
function ViolationBanner({
  overspeed,
  zone,
}: {
  overspeed: { spd: number; limit: number } | null
  zone: string | null
}) {
  return (
    <div
      role="alert"
      aria-label={tr('Pelanggaran')}
      className="flex w-full max-w-[560px] items-center gap-3 rounded-float border-2 border-st-breakdown bg-surface-1 p-3 shadow-float max-md:p-2"
    >
      <span
        aria-hidden
        className="flex size-11 shrink-0 items-center justify-center rounded-control bg-st-breakdown text-bg max-md:size-9"
      >
        <TriangleAlert className="size-6 max-md:size-5" />
      </span>
      <div className="flex min-w-0 flex-col">
        {overspeed ? (
          <span className="tabular text-title font-semibold text-ink max-md:text-section">
            {tr('Overspeed {0} / {1} km/jam', overspeed.spd, overspeed.limit)}
          </span>
        ) : null}
        {zone ? (
          <span className="text-title font-semibold text-ink max-md:text-section">
            {tr('Masuk zona terlarang: {0}', zone)}
          </span>
        ) : null}
      </div>
    </div>
  )
}

/**
 * Penanda muatan truk (docs/14 T-7): blok penuh lebar dengan ikon + tulisan besar, bukan warna saja.
 * Bermuatan = kuning aksen penuh, Kosong = abu-abu bergaris. Sumbernya `ld` dari worker (geofence muat/buang).
 */
function LoadIndicator({
  loaded,
  material,
  className,
}: {
  loaded: boolean
  material: string | null
  className?: string
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex items-center gap-4 px-5 py-3 max-md:gap-3 max-md:px-4 max-md:py-2',
        loaded ? 'bg-accent text-accent-ink' : 'bg-surface-2 text-ink',
        className,
      )}
    >
      <LoadIcon loaded={loaded} />
      <span className="flex min-w-0 flex-col">
        <span className="stretch-condensed text-kpi leading-none font-bold tracking-wide uppercase max-md:text-title">
          {loaded ? tr('Bermuatan') : tr('Kosong')}
        </span>
        <span className={cn('truncate text-dense', loaded ? 'text-accent-ink' : 'text-ink-2')}>
          {loaded
            ? material
              ? tr('Membawa {0} ke dumping point', material)
              : tr('Menuju dumping point')
            : tr('Menuju front untuk dimuat')}
        </span>
      </span>
    </div>
  )
}

/** Kotak ikon muatan: terisi gelap saat bermuatan, garis putus-putus saat kosong (bentuk beda, bukan warna saja). */
function LoadIcon({ loaded }: { loaded: boolean }) {
  const Icon = loaded ? PackageCheck : PackageOpen
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-12 shrink-0 items-center justify-center rounded-control border-2 max-md:size-10',
        loaded ? 'border-accent-ink bg-accent-ink text-accent' : 'border-dashed border-ink-2 text-ink-2',
      )}
    >
      <Icon className="size-7 max-md:size-6" />
    </span>
  )
}

function Sheet({
  title,
  onClose,
  overMap,
  children,
}: {
  title: string
  onClose: () => void
  /** mulai 1024 px cuma menutup kotak peta (induknya), panel kanan dan bar tetap bisa ditekan */
  overMap?: boolean
  children: React.ReactNode
}) {
  return (
    <div
      role="dialog"
      aria-modal={!overMap}
      aria-label={title}
      className={cn(
        'fixed inset-0 flex flex-col bg-bg p-6 max-md:p-4',
        LAYER.sheet,
        overMap && 'lg:absolute lg:p-4',
      )}
    >
      <div className="mb-5 flex items-center justify-between gap-3 max-md:mb-4">
        <h2 className="text-title font-semibold text-ink">{title}</h2>
        <Button variant="secondary" size="touch" onClick={onClose} aria-label={tr('Tutup')}>
          <X /> {tr('Tutup')}
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </div>
  )
}

/** Tombol status yang sedang berlaku: cincin warna teks (kontras di tema siang dan malam) + centang, bukan warna saja. */
const ACTIVE_RING = 'ring-[3px] ring-ink ring-offset-2 ring-offset-bg'

/** "Status sekarang: Delay: Isi BBM" di atas lembar Problem productivity. */
function CurrentStatus({ text }: { text: string }) {
  const st = useTablet((s) => s.me?.st)
  const down = useTablet((s) => s.downSince !== null)
  return (
    <p className="flex items-center gap-2 rounded-control border border-line bg-surface-1 px-4 py-3 text-section text-ink">
      {st ? <span aria-hidden className={cn('size-3 shrink-0 rounded-full', STATUS_DOT[st])} /> : null}
      {down ? tr('Status terakhir: {0}', text) : tr('Status sekarang: {0}', text)}
    </p>
  )
}

/** Satu tombol alasan: kode kecil + nama, pin kalau disematkan, cincin + centang kalau sedang berlaku. */
function ReasonButton({
  c,
  active,
  busy,
  onPick,
  showKind,
}: {
  c: ReasonOption
  active: boolean
  busy: boolean
  onPick: () => void
  /** hasil cari: tampilkan jenisnya (Standby / Delay / Idle Front ...) */
  showKind?: boolean
}) {
  const idle = IDLE_GROUPS.find((g) => g.prefix === c.code[0])
  const standby = c.category === 'standby'
  const kind = idle ? tr('Idle {0}', idle.label) : standby ? 'Standby' : 'Delay'
  return (
    <button
      type="button"
      disabled={busy}
      aria-pressed={active}
      onClick={onPick}
      className={cn(
        'flex min-h-20 items-center gap-3 rounded-control border border-line bg-surface-1 px-4 py-2 text-left active:bg-surface-3 disabled:opacity-50',
        active && ACTIVE_RING,
      )}
    >
      <span
        className={cn(
          'tabular flex size-12 shrink-0 items-center justify-center rounded-control text-section font-bold',
          standby ? 'bg-st-standby/15 text-st-standby' : 'bg-st-delay/15 text-st-delay',
        )}
      >
        {idle ? idleLabel(c.code) : c.code}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-section font-semibold break-words text-ink">{c.name}</span>
        {showKind || c.pinned ? (
          <span className="flex items-center gap-1 text-dense text-ink-2">
            {c.pinned ? <Pin className="size-3.5 shrink-0 text-accent-text" aria-hidden /> : null}
            {[showKind ? kind : null, c.pinned ? tr('Disematkan') : null].filter(Boolean).join(', ')}
          </span>
        ) : null}
      </span>
      {active ? <Check className="size-6 shrink-0 text-accent-text" aria-hidden /> : null}
    </button>
  )
}

/**
 * Laporan breakdown di lembar Laporan Event: operator cukup menulis kerusakannya (tanpa pilih kategori), lokasi
 * terkirim otomatis. Kategori dipilih mekanik/dispatcher di papan Breakdown.
 */
function BreakdownReport({ refresh }: { refresh: () => void }) {
  const loc = useTablet((s) => s.me?.loc)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const text = note.trim()
  const ok = text.length >= 3
  const send = async () => {
    setBusy(true)
    try {
      const r = await sendOrQueue({
        kind: 'breakdown',
        payload: { categoryCode: BD_OTHER, note: text },
        label: `Breakdown: ${text}`,
      })
      if (r !== 'sent') {
        // masuk antrean: lembar ditutup supaya pita "Control room BELUM tahu" kelihatan
        if (r === 'queued') useTablet.setState({ overlay: null })
        else setBusy(false)
        return
      }
      toast.success(tr('Laporan breakdown terkirim ke control room'))
      // overlay tetap terbuka: lembar berganti jadi Status breakdown begitu breakdown masuk state
      useTablet.setState({ overlay: 'breakdown' })
      refresh()
      // tetap terkunci sampai lembar berganti: tap kedua dulu kirim POST lagi dan dapat 409 "masih punya breakdown"
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : tr('Laporan belum terkirim, coba lagi'))
      setBusy(false)
    }
  }
  return (
    <form
      aria-labelledby="bd-title"
      className="flex flex-col gap-3 rounded-control border-2 border-st-breakdown/70 bg-st-breakdown/10 p-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (ok) void send()
      }}
    >
      <div className="flex items-center gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-control bg-st-breakdown text-bg">
          <Wrench className="size-6" aria-hidden />
        </span>
        <div className="flex min-w-0 flex-col">
          <h3 id="bd-title" className="text-title font-semibold text-ink">
            Breakdown
          </h3>
          <span className="text-dense text-ink-2">
            {loc
              ? tr('Unit rusak? Tulis kerusakannya. Lokasi {0} terkirim otomatis.', loc)
              : tr('Unit rusak? Tulis kerusakannya. Lokasi terkirim otomatis.')}
          </span>
        </div>
      </div>
      <label htmlFor="bd-note" className="sr-only">
        {tr('Tulis kerusakannya')}
      </label>
      <textarea
        // biome-ignore lint/a11y/noAutofocus: operator baru menekan Lapor breakdown, langsung menulis kerusakannya
        autoFocus
        id="bd-note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={500}
        rows={3}
        placeholder={tr('Contoh: ban kanan belakang bocor, rem bunyi, AC mati')}
        aria-describedby="bd-note-hint"
        aria-required
        className="min-h-28 w-full resize-none rounded-control border-2 border-line bg-surface-1 p-4 text-section text-ink placeholder:text-ink-3 focus:border-accent-line focus:outline-none"
      />
      <div id="bd-note-hint" className="flex items-center justify-between gap-4 text-dense">
        <span className="text-ink-2">{tr('Minimal 3 huruf. Mekanik yang menentukan kategorinya.')}</span>
        <span className="tabular shrink-0 text-ink-3">{note.length} / 500</span>
      </div>
      <Button
        type="submit"
        variant="destructive"
        size="touch"
        className="h-16 text-title max-md:text-section"
        disabled={busy || !ok}
      >
        <Wrench /> {tr('Kirim laporan breakdown')}
      </Button>
    </form>
  )
}

/**
 * Lembar Laporan Event (docs/14 T-1..T-3): Lanjut operasi, laporan Breakdown, dan problem productivity (Standby,
 * Delay, Idle) dengan kotak cari. Urutan alasan: disematkan (Master Data) dulu, lalu paling sering dipakai unit ini
 * 7 hari terakhir.
 */
function EventReportSheet({
  state,
  statusText,
  workStarted,
  onClose,
  refresh,
}: {
  state: TabletState
  statusText: string
  workStarted: boolean
  onClose: () => void
  refresh: () => void
}) {
  const st = useTablet((s) => s.me?.st)
  const rs = useTablet((s) => s.me?.rs)
  const isActive = (status: string, code: string | null) => st === status && (code === null || rs === code)
  const [busy, setBusy] = useState(false)
  const set = async (status: string, reasonCode: string | null, label: string) => {
    setBusy(true)
    try {
      const r = await sendOrQueue({
        kind: 'status',
        payload: { status, reasonCode },
        label: `Status: ${label}`,
        // mulai kerja pertama butuh penugasan yang pasti masih berlaku: tidak pernah menunggu di antrean
        online: status === 'operating' && !workStarted,
      })
      if (r === 'refused') return
      if (r === 'sent') toast.success(`Status: ${label}`)
      onClose()
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : tr('Status belum terkirim'))
    } finally {
      setBusy(false)
    }
  }
  const [group, setGroup] = useState<IdleGroup | null>(null)
  const [q, setQ] = useState('')
  const codes = useMemo(() => selectableReasons(state.delayCodes), [state.delayCodes])
  const pick = (list: string[]) => codes.filter((c) => list.includes(c.code))
  const groupCodes = (g: IdleGroup) => codes.filter((c) => c.code.startsWith(g.prefix))
  const choose = (c: ReasonOption) =>
    void set(
      reasonStatus(c),
      c.code,
      IDLE_GROUPS.some((g) => g.prefix === c.code[0]) ? `${idleLabel(c.code)} ${c.name}` : c.name,
    )
  const found = q.trim() ? searchReasons(codes, q) : null
  // Lapor breakdown dibuka dari tombol merah di atas (feedback 14 Nov: dulu di paling bawah, harus digulir)
  const [bdForm, setBdForm] = useState(false)

  if (bdForm) {
    return (
      <Sheet title={tr('Lapor breakdown')} onClose={onClose}>
        <div className="flex flex-col gap-4 p-1.5">
          <Button
            key="back"
            variant="secondary"
            size="touch"
            className="self-start"
            onClick={() => setBdForm(false)}
          >
            <ChevronLeft /> {tr('Kembali|nav')}
          </Button>
          <BreakdownReport refresh={refresh} />
        </div>
      </Sheet>
    )
  }

  if (group) {
    return (
      <Sheet title={tr('Idle: {0}', tr(group.label))} onClose={onClose}>
        <div className="flex flex-col gap-4 p-1.5">
          {/* key: jangan pakai ulang elemen tombol kuning "Lanjut operasi" (transisi warna kuning ke abu-abu) */}
          <Button
            key="back"
            variant="secondary"
            size="touch"
            className="self-start"
            onClick={() => setGroup(null)}
          >
            <ChevronLeft /> {tr('Kembali|nav')}
          </Button>
          <CurrentStatus text={statusText} />
          <p className="text-section text-ink-2">{tr('Pilih masalah yang bikin unit idle.')}</p>
          <div className="grid grid-cols-3 gap-3 max-md:grid-cols-1">
            {groupCodes(group).map((c) => (
              <ReasonButton
                key={c.code}
                c={c}
                busy={busy}
                active={isActive('delay', c.code)}
                onPick={() => choose(c)}
              />
            ))}
          </div>
        </div>
      </Sheet>
    )
  }

  return (
    <Sheet title={tr('Laporan Event')} onClose={onClose}>
      {/* p-1.5: cincin tombol aktif (ring + offset 5 px) tidak terpotong tepi gulir.
          Satu kolom (feedback 12 Nov): status, Lanjut operasi + Lapor breakdown sebaris (feedback 14 Nov: breakdown
          kelihatan tanpa gulir), cari, alasan Standby/Delay, Idle. */}
      <div className="flex flex-col gap-6 p-1.5 max-md:gap-5">
        <div className="flex flex-col gap-4">
          <CurrentStatus text={statusText} />
          <div className="grid grid-cols-2 gap-3 max-md:grid-cols-1">
            <Button
              size="touch"
              className={cn('h-20 text-title', isActive('operating', null) && ACTIVE_RING)}
              disabled={busy}
              aria-pressed={isActive('operating', null)}
              onClick={() => void set('operating', null, tr('Operasi'))}
            >
              {isActive('operating', null) ? <Check /> : null}
              {tr('Lanjut operasi')}
            </Button>
            <Button
              variant="destructive"
              size="touch"
              className="h-20 text-title"
              disabled={busy}
              onClick={() => setBdForm(true)}
            >
              <Wrench aria-hidden /> {tr('Lapor breakdown')}
            </Button>
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-6 max-md:gap-5">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-4 size-6 -translate-y-1/2 text-ink-3"
              aria-hidden
            />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={tr('Cari: hujan, licin, fuel')}
              aria-label={tr('Cari masalah')}
              className="h-16 w-full rounded-control border-2 border-line bg-surface-1 pr-16 pl-13 text-section text-ink placeholder:text-ink-3 focus:border-accent-line focus:outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            {q ? (
              <button
                type="button"
                onClick={() => setQ('')}
                aria-label={tr('Hapus pencarian')}
                className="absolute top-1/2 right-2 flex size-12 -translate-y-1/2 items-center justify-center rounded-control text-ink-2 active:bg-surface-3"
              >
                <X className="size-6" aria-hidden />
              </button>
            ) : null}
          </div>
          {found ? (
            <section aria-label={tr('Hasil cari')}>
              <h3 className="mb-3 text-section font-semibold text-ink-2">
                {tr('{0} alasan cocok', found.length)}
              </h3>
              {found.length === 0 ? (
                <p className="rounded-control border border-line bg-surface-1 px-4 py-5 text-section text-ink-2">
                  {tr('Tidak ada yang cocok. Coba kata lain, atau tekan Lapor breakdown kalau unit rusak.')}
                </p>
              ) : (
                <div className="grid grid-cols-4 gap-3 max-lg:grid-cols-2 max-md:grid-cols-1">
                  {found.map((c) => (
                    <ReasonButton
                      key={c.code}
                      c={c}
                      busy={busy}
                      showKind
                      active={isActive(reasonStatus(c), c.code)}
                      onPick={() => choose(c)}
                    />
                  ))}
                </div>
              )}
            </section>
          ) : (
            <>
              {(
                [
                  { title: 'Standby', status: 'standby', list: STANDBY_CODES },
                  { title: 'Delay', status: 'delay', list: DELAY_CODES },
                ] as const
              ).map((sec) => (
                <section key={sec.status}>
                  <h3 className="mb-3 text-section font-semibold text-ink-2">{sec.title}</h3>
                  <div className="grid grid-cols-4 gap-3 max-lg:grid-cols-2 max-md:grid-cols-1">
                    {pick([...sec.list]).map((c) => (
                      <ReasonButton
                        key={c.code}
                        c={c}
                        busy={busy}
                        active={isActive(sec.status, c.code)}
                        onPick={() => choose(c)}
                      />
                    ))}
                  </div>
                </section>
              ))}
              <IdleSection
                groups={IDLE_GROUPS}
                count={(g) => groupCodes(g).length}
                active={(g) => st === 'delay' && rs?.[0] === g.prefix}
                busy={busy}
                onOpen={setGroup}
              />
            </>
          )}
        </div>
      </div>
    </Sheet>
  )
}

function IdleSection({
  groups,
  count,
  active: isGroupActive,
  busy,
  onOpen,
}: {
  groups: readonly IdleGroup[]
  count: (g: IdleGroup) => number
  active: (g: IdleGroup) => boolean
  busy: boolean
  onOpen: (g: IdleGroup) => void
}) {
  return (
    <section>
      <h3 className="mb-3 text-section font-semibold text-ink-2">Idle</h3>
      <div className="grid grid-cols-3 gap-3 max-md:grid-cols-1">
        {groups.map((g) => {
          const active = isGroupActive(g)
          return (
            <button
              key={g.prefix}
              type="button"
              disabled={busy}
              aria-pressed={active}
              onClick={() => onOpen(g)}
              className={cn(
                'flex h-24 items-center gap-4 rounded-control border border-st-delay/60 bg-st-delay/10 px-4 text-left active:bg-st-delay/20 disabled:opacity-50 max-md:h-20',
                active && ACTIVE_RING,
              )}
            >
              <span className="stretch-condensed flex size-14 shrink-0 items-center justify-center rounded-control bg-st-delay text-kpi font-bold text-bg max-md:size-12 max-md:text-title">
                {g.short}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-title font-semibold text-ink">{tr(g.label)}</span>
                <span className="text-dense text-ink-2">{tr('{0} masalah', count(g))}</span>
              </span>
              {active ? <Check className="ml-auto size-6 shrink-0 text-accent-text" aria-hidden /> : null}
            </button>
          )
        })}
      </div>
    </section>
  )
}

/** Baris keterangan breakdown. Rincian P2H tidak lolos dipecah jadi daftar poin. */
function DescriptionLines({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-3">
      {text.split('\n').map((line, i) => {
        const p2h = line.match(/^P2H tidak lolos \((\d+) poin\): (.*)$/)
        if (!p2h) {
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: baris keterangan statis, urutan tetap
            <p key={i} className="text-section text-ink">
              {line}
            </p>
          )
        }
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: baris keterangan statis, urutan tetap
          <div key={i} className="flex flex-col gap-2">
            <p className="text-dense font-semibold text-st-breakdown">
              {tr('P2H tidak lolos, {0} poin', p2h[1] ?? '')}
            </p>
            <ul className="flex flex-col gap-1.5">
              {(p2h[2] ?? '').split('; ').map((item) => (
                <li key={item} className="flex items-start gap-2 text-section text-ink">
                  <X className="mt-0.5 size-5 shrink-0 text-st-breakdown" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </div>
  )
}

/** Breakdown yang sedang berjalan: ringkasan di kiri, progres penanganan di kanan (HP: bertumpuk). */
function ActiveBreakdown({
  b,
  onClose,
}: {
  b: NonNullable<ReturnType<typeof useTablet.getState>['breakdown']>
  onClose: () => void
}) {
  const idx = BD_STEPS.findIndex((s) => s.key === b.status)
  return (
    <Sheet title={tr('Status breakdown')} onClose={onClose}>
      {/* lg: dua kartu setinggi isinya (feedback 14 Nov: kartu kiri setinggi layar menyisakan ruang kosong besar) */}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] max-md:gap-3">
        <section className="flex flex-col gap-5 rounded-control border border-st-breakdown/60 bg-st-breakdown/10 p-6 max-md:gap-4 max-md:p-4">
          <div className="flex items-center gap-4">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-control bg-st-breakdown text-bg">
              <Wrench className="size-7" />
            </span>
            <div className="flex flex-col">
              <span className="text-dense font-semibold text-st-breakdown">{tr('Unit breakdown')}</span>
              <span className="text-kpi font-semibold text-ink max-md:text-title">{b.categoryName}</span>
            </div>
          </div>

          <dl className="grid grid-cols-3 gap-4 border-y border-line py-4 max-md:grid-cols-1 max-md:gap-2">
            <div className="flex flex-col gap-0.5">
              <dt className="text-dense text-ink-2">{tr('Lokasi')}</dt>
              <dd className="text-section text-ink">{b.locationLabel ?? '-'}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-dense text-ink-2">{tr('Dilaporkan')}</dt>
              <dd className="tabular text-section text-ink">{fmtTimeSec(b.reportedAt)}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-dense text-ink-2">{tr('Mekanik')}</dt>
              <dd className="text-section text-ink">{b.assignedTo ?? tr('Belum ditugaskan')}</dd>
            </div>
          </dl>

          {b.description ? <DescriptionLines text={b.description} /> : null}

          <div className="flex items-center justify-between gap-4 rounded-control bg-surface-1 px-4 py-3 max-md:flex-col max-md:items-stretch">
            <p className="text-section text-ink-2">
              {tr('Unit belum bisa dipakai sampai control room menyelesaikan perbaikan.')}
            </p>
            <Button
              variant="secondary"
              size="touch"
              className="shrink-0"
              onClick={() => useTablet.setState({ overlay: 'chat' })}
            >
              <MessageSquare /> {tr('Chat dispatcher')}
            </Button>
          </div>
        </section>

        <section className="flex flex-col gap-4 rounded-control border border-line bg-surface-1 p-6 max-md:p-4">
          <h3 className="text-section font-semibold text-ink-2">{tr('Progres penanganan')}</h3>
          <ol className="flex flex-col">
            {BD_STEPS.map((s, i) => {
              const done = i < idx
              const current = i === idx
              const last = i === BD_STEPS.length - 1
              return (
                <li key={s.key} className="flex gap-4">
                  <div className="flex flex-col items-center">
                    <span
                      className={cn(
                        'flex size-10 shrink-0 items-center justify-center rounded-full border-2 text-section font-semibold',
                        done
                          ? 'border-st-operating bg-st-operating text-bg'
                          : current
                            ? 'border-accent-line bg-accent text-accent-ink'
                            : 'border-line text-ink-3',
                      )}
                    >
                      {done ? <Check className="size-5" /> : i + 1}
                    </span>
                    {last ? null : (
                      <span className={cn('min-h-6 w-0.5 flex-1', done ? 'bg-st-operating' : 'bg-line')} />
                    )}
                  </div>
                  <div className={cn('flex flex-col pt-2', last ? '' : 'pb-5')}>
                    <span
                      className={cn(
                        'text-section',
                        done || current ? 'font-semibold text-ink' : 'text-ink-3',
                      )}
                    >
                      {s.label}
                    </span>
                    {current ? <span className="text-dense text-accent">{tr('Tahap sekarang')}</span> : null}
                    {s.key === 'mechanic_dispatched' && b.assignedTo && (done || current) ? (
                      <span className="text-dense text-ink-2">{b.assignedTo}</span>
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ol>
        </section>
      </div>
    </Sheet>
  )
}

/** Overlay status/breakdown: breakdown masih terbuka = Status breakdown, selain itu lembar Laporan Event. */
function EventSheet({
  state,
  statusText,
  workStarted,
  onClose,
  refresh,
}: {
  state: TabletState
  statusText: string
  workStarted: boolean
  onClose: () => void
  refresh: () => void
}) {
  const breakdown = useTablet((s) => s.breakdown)
  const active = breakdown && breakdown.status !== 'resolved' ? breakdown : null
  if (active) return <ActiveBreakdown b={active} onClose={onClose} />
  // belum ada breakdown terbuka (mis. baru terkirim, state belum masuk): lembar Laporan Event
  return (
    <EventReportSheet
      state={state}
      statusText={statusText}
      workStarted={workStarted}
      onClose={onClose}
      refresh={refresh}
    />
  )
}

function ChatSheet({ state, onClose }: { state: TabletState; onClose: () => void }) {
  const messages = useTablet((s) => s.messages)
  const items = useQueue((s) => s.items)
  const unsent = items.filter((i) => i.kind === 'message')
  const connected = useTablet((s) => s.connected)
  // boolean saja: posisi/kecepatan berubah tiap detik, daftar pesan cuma render ulang saat status berhenti/jalan berubah
  const moving = useTablet((s) => (s.me?.spd ?? 0) > state.rules.chatBlockOverKmh)
  const [text, setText] = useState('')
  const end = useRef<HTMLDivElement>(null)

  // biome-ignore lint/correctness/useExhaustiveDependencies: tandai dibaca saat panel dibuka / pesan baru
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
    markDispatcherRead()
  }, [messages.length, unsent.length])

  const { send: sendMessage, sending } = useSendMessage()
  const send = async (body: string, quickCode: string | null) => {
    if (await sendMessage(body, quickCode)) setText('')
  }

  return (
    <Sheet title={tr('Chat control room')} onClose={onClose} overMap>
      <div className="grid h-full grid-cols-1 grid-rows-[minmax(0,1fr)_auto] gap-3">
        <div className="flex min-h-0 flex-col gap-2 overflow-y-auto rounded-control border border-line bg-surface-1 p-4">
          {messages.length === 0 && unsent.length === 0 ? (
            <p className="text-section text-ink-2">{tr('Belum ada pesan. Pakai pesan cepat di bawah.')}</p>
          ) : null}
          {messages.map((m) => (
            <div
              key={m.id}
              className={cn(
                'max-w-[80%] rounded-float border border-line px-4 py-2.5',
                m.senderKind === 'operator' ? 'self-end bg-surface-3' : 'self-start bg-surface-2',
              )}
            >
              <p className="text-dense text-ink-2">
                {m.senderKind === 'operator' ? tr('Saya') : 'Control room'}
              </p>
              <p className="text-section text-ink">{m.body}</p>
              <p className="tabular text-right text-dense text-ink-3">{fmtTimeSec(m.createdAt)}</p>
            </div>
          ))}
          {unsent.map((i) => (
            <div
              key={i.clientId}
              className="max-w-[80%] self-end rounded-float border border-st-delay border-dashed bg-surface-3 px-4 py-2.5"
            >
              <p className="text-dense text-ink-2">{tr('Saya')}</p>
              <p className="text-section text-ink">{String(i.payload.body ?? '')}</p>
              <p className="tabular text-right text-dense text-ink-2">
                {i.rejected ? tr('Tidak diterima: {0}', i.rejected) : tr('Belum terkirim')}
              </p>
            </div>
          ))}
          <div ref={end} />
        </div>
        <div className="flex min-h-0 flex-col gap-3">
          {/* tiga baris kelihatan, sisanya digulir: riwayat pesan tetap punya tempat */}
          <div className="grid max-h-52 grid-cols-2 gap-2 overflow-y-auto max-md:grid-cols-1">
            {state.quickMessages.map((q) => (
              <Button
                key={q.code}
                variant="secondary"
                size="touch"
                className="h-16 justify-start whitespace-normal text-left"
                disabled={sending}
                onClick={() => void send(q.text, q.code)}
              >
                {q.text}
              </Button>
            ))}
          </div>
          {moving || !connected ? (
            <p className="rounded-control border border-st-delay/60 bg-st-delay/10 px-4 py-3 text-section text-ink">
              {connected
                ? tr('Ketik pesan saat unit berhenti. Saat jalan pakai tombol pesan cepat.')
                : tr('Tanpa koneksi hanya pesan cepat yang bisa dipakai, dikirim saat sinyal kembali.')}
            </p>
          ) : (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (text.trim()) void send(text.trim(), null)
              }}
            >
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  // Enter = kirim (seperti kotak satu baris sebelumnya), Shift+Enter = baris baru
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    e.currentTarget.form?.requestSubmit()
                  }
                }}
                aria-label={tr('Tulis pesan')}
                placeholder={tr('Tulis pesan')}
                maxLength={500}
                className="h-16 min-w-0 flex-1 resize-none rounded-control border border-line bg-surface-2 px-4 py-4 text-section text-ink placeholder:text-ink-3 focus:border-accent-line focus:outline-none"
              />
              <Button type="submit" size="touch" disabled={!text.trim() || sending}>
                {tr('Kirim')}
              </Button>
            </form>
          )}
        </div>
      </div>
    </Sheet>
  )
}

/**
 * Perintah dispatch: popup besar di tengah yang menghalangi (meeting 11 Des) sampai operator menekan "Terima".
 * Bar atas (Menu) dan bar bawah (Chat) tetap bisa dipakai, sama seperti Arahan penugasan.
 */
function OrderCard({ loaders, onAccepted }: { loaders: Record<string, string>; onAccepted: () => void }) {
  const orders = useTablet((s) => s.orders)
  const [busy, setBusy] = useState(false)
  // perintah terbaru yang berlaku (perintah lama untuk unit yang sama sudah dibatalkan server)
  const o = orders.at(-1)
  if (!o) return null
  return (
    <div
      className={cn(
        'fixed inset-x-0 top-14 bottom-24 flex items-center justify-center bg-bg/85 p-6 max-md:bottom-20 max-md:p-3',
        LAYER.orderCard,
      )}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={tr('Perintah dari control room')}
        className="flex max-h-full w-full max-w-[960px] flex-col gap-6 overflow-y-auto rounded-float border-2 border-accent-line bg-surface-1 p-8 shadow-float max-md:gap-4 max-md:p-4"
      >
        <div className="flex min-w-0 flex-col gap-2">
          <span className="text-section font-medium text-accent-text max-md:text-dense">
            {tr('Perintah dari control room')}
          </span>
          <p className="text-title font-semibold text-ink max-md:text-section">
            {orderText(o, (f) => loaders[f] ?? f)}
          </p>
          {o.note ? <p className="text-section text-ink-2">{o.note}</p> : null}
        </div>
        <Button
          size="touch"
          className="h-20 w-full text-title max-md:h-16"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await api(`/api/tablet/orders/${o.id}/ack`, { method: 'POST' })
              // konfirmasi "Perintah diterima" datang sebagai toast tablet lewat SSE
              useTablet.setState((s) => ({ orders: s.orders.filter((x) => x.id !== o.id) }))
              onAccepted()
            } catch (e) {
              if (e instanceof ApiError && e.status === 409) {
                // dibatalkan / diganti / sudah diterima: buang kartu basi, ambil ulang perintah yang berlaku
                useTablet.setState((s) => ({ orders: s.orders.filter((x) => x.id !== o.id) }))
                toast.info(e.message)
                onAccepted()
              } else toast.error(e instanceof ApiError ? e.message : tr('Belum terkirim, coba lagi'))
            } finally {
              setBusy(false)
            }
          }}
        >
          {tr('Terima')}
        </Button>
      </div>
    </div>
  )
}

/** Broadcast terbaru yang belum dijawab "Mengerti" (id yang sudah dijawab disimpan, 50 terakhir). */
function usePendingBroadcast() {
  const broadcasts = useTablet((s) => s.broadcasts)
  const [dismissed, setDismissed] = useState<number[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(siteKey('fms.tablet.dismissed')) ?? '[]') as number[]
    } catch {
      return []
    }
  })
  const pending = broadcasts.filter((b) => !dismissed.includes(b.id)).slice(-1)[0]
  const acknowledge = (id: number) => {
    const next = [...dismissed, id]
    setDismissed(next)
    try {
      localStorage.setItem(siteKey('fms.tablet.dismissed'), JSON.stringify(next.slice(-50)))
    } catch {
      // penyimpanan tidak tersedia, cukup di memori
    }
  }
  return { pending, acknowledge }
}

/** Broadcast pesan cepat "Kondisi aman. Semua unit lanjut kerja." (data/master/quick-messages.json). */
const ALL_CLEAR_CODE = 'BC06'

/**
 * Broadcast control room (Abel 20 Des): popup besar di tengah yang mengunci layar seperti pesan dispatcher.
 * Garis di atas popup terisi selama `BROADCAST_MS`; begitu penuh popup tertutup sendiri dan dianggap sudah dibaca
 * (sama dengan Mengerti), supaya operator yang sedang menyetir tidak tertahan. Di atas popup lain (`toastStack`).
 * Kondisi aman = hijau dengan centang, broadcast lain = kuning dengan segitiga peringatan.
 */
function BroadcastModal({
  message,
  allClear,
  onAck,
}: {
  message: TabletMessage
  allClear: boolean
  onAck: () => void
}) {
  const Icon = allClear ? CircleCheck : TriangleAlert
  // garis mulai 0 lalu di frame berikutnya ke 100% dengan transisi linear selama BROADCAST_MS
  const [full, setFull] = useState(false)
  const ack = useRef(onAck)
  ack.current = onAck
  useEffect(() => {
    // dua frame: lebar 0 harus sempat tergambar dulu, kalau tidak transisi langsung lompat ke penuh
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => setFull(true))
    })
    const t = setTimeout(() => ack.current(), BROADCAST_MS)
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(t)
    }
  }, [])
  return (
    <div
      className={cn(
        'fixed inset-0 flex items-center justify-center bg-bg/85 p-6 max-md:p-3',
        LAYER.toastStack,
      )}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="broadcast-modal-title"
        aria-describedby="broadcast-modal-body"
        className={cn(
          'relative flex max-h-full w-full max-w-[960px] flex-col gap-6 overflow-hidden overflow-y-auto rounded-float border-2 bg-surface-1 p-8 shadow-float max-md:gap-4 max-md:p-4',
          allClear ? 'border-st-operating' : 'border-accent-line',
        )}
      >
        {/* garis waktu: penuh = popup tertutup sendiri */}
        <span aria-hidden className="absolute inset-x-0 top-0 h-2 bg-surface-2">
          <span
            className={cn(
              'block h-full ease-linear',
              allClear ? 'bg-st-operating' : 'bg-accent',
              full ? 'w-full' : 'w-0',
            )}
            style={{ transitionProperty: 'width', transitionDuration: `${BROADCAST_MS}ms` }}
          />
        </span>
        <div className="mt-2 flex items-center gap-4">
          <span
            className={cn(
              'flex size-16 shrink-0 items-center justify-center rounded-control',
              allClear ? 'bg-st-operating text-bg' : 'bg-accent text-accent-ink',
            )}
          >
            <Icon className="size-8" aria-hidden />
          </span>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="text-section font-medium text-ink-2">{tr('Broadcast')}</span>
            <h2 id="broadcast-modal-title" className="text-title font-semibold text-ink">
              {message.senderName ?? tr('Control room')}
            </h2>
          </div>
          <span className="tabular shrink-0 text-section text-ink-2">
            {fmtTimeSec(new Date(message.createdAt))}
          </span>
        </div>
        <p
          id="broadcast-modal-body"
          className="rounded-control bg-surface-2 px-6 py-5 text-kpi font-semibold whitespace-pre-line text-ink max-md:px-4 max-md:py-4 max-md:text-title"
        >
          {message.body}
        </p>
        <Button
          size="touch"
          variant={allClear ? 'success' : 'default'}
          className="h-20 w-full text-title max-md:h-16"
          onClick={onAck}
        >
          {tr('Mengerti')}
        </Button>
      </div>
    </div>
  )
}
