import { fmtTime } from '@fms/domain'
import { CloudOff, TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { confirm } from '@/components/ui/confirm-dialog'
import { tr } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import {
  dismissRejected,
  dropQueue,
  type FlushResult,
  flushQueue,
  pendingOf,
  type QueueItem,
  useQueue,
} from './offline-queue'

/** Pita di layar utama selama ada kiriman yang belum terkirim atau tidak diterima. Ketuk = daftar lengkapnya. */
export function QueueBar({ onOpen }: { onOpen: () => void }) {
  const items = useQueue((s) => s.items)
  if (items.length === 0) return null
  const pending = pendingOf(items)
  const breakdown = pending.some((i) => i.kind === 'breakdown')
  const rejected = items.length - pending.length
  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="tablet-queue"
      className={cn(
        'flex min-h-12 shrink-0 items-center gap-2 border-b px-4 py-2 text-left text-section text-ink max-md:px-3 max-md:text-dense',
        breakdown || rejected > 0
          ? 'border-st-breakdown bg-st-breakdown/15'
          : 'border-st-delay bg-st-delay/15',
      )}
    >
      {breakdown || rejected > 0 ? (
        <TriangleAlert className="size-5 shrink-0" aria-hidden />
      ) : (
        <CloudOff className="size-5 shrink-0" aria-hidden />
      )}
      <span role={breakdown ? 'alert' : 'status'}>
        {[
          breakdown ? tr('Breakdown belum terkirim. Control room BELUM tahu, pakai radio.') : null,
          pending.length > 0 ? tr('Belum terkirim ({0})', pending.length) : null,
          rejected > 0 ? tr('Tidak diterima ({0}), ketuk untuk lihat alasannya', rejected) : null,
        ]
          .filter(Boolean)
          .join('. ')}
      </span>
    </button>
  )
}

/** Isi antrean: yang masih menunggu dan yang tidak diterima beserta alasannya. */
export function QueueList() {
  const items = useQueue((s) => s.items)
  const rejected = items.some((i) => i.rejected)
  if (items.length === 0)
    return <p className="text-section text-ink-2">{tr('Tidak ada laporan yang menunggu.')}</p>
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-2">
        {items.map((i) => (
          <QueueRow key={i.clientId} item={i} />
        ))}
      </ul>
      {rejected ? (
        <Button variant="secondary" size="touch" className="self-start" onClick={dismissRejected}>
          {tr('Mengerti, hapus yang tidak diterima')}
        </Button>
      ) : null}
    </div>
  )
}

function QueueRow({ item }: { item: QueueItem }) {
  return (
    <li className="flex flex-col gap-1 rounded-control border border-line bg-surface-1 px-4 py-3">
      <span className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 text-section font-semibold break-words text-ink">{item.label}</span>
        <span className="tabular shrink-0 text-dense text-ink-2">{fmtTime(item.at)}</span>
      </span>
      <span className="text-section text-ink-2">
        {item.rejected
          ? tr('Tidak diterima: {0}', item.rejected)
          : item.kind === 'breakdown'
            ? tr('Belum terkirim. Control room BELUM tahu, pakai radio.')
            : tr('Belum terkirim')}
      </span>
    </li>
  )
}

/**
 * Sebelum layar login: kiriman operator sebelumnya dikirim dulu atas namanya sendiri. Login butuh koneksi juga, jadi
 * menunggu di sini tidak menahan apa pun yang sebenarnya bisa jalan.
 */
export function QueueGate() {
  const items = useQueue((s) => s.items)
  const [result, setResult] = useState<FlushResult | null>(null)
  const send = () => {
    setResult(null)
    void flushQueue().then(setResult)
  }
  // sekali saat layar dibuka, sesudahnya diulang timer TabletApp
  useEffect(send, [])
  const pending = pendingOf(items).length > 0
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-6 p-8 max-md:gap-4 max-md:p-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-title font-semibold text-ink">{tr('Laporan operator sebelumnya')}</h1>
        <p role="status" className="text-section text-ink-2">
          {!pending
            ? tr('Laporan ini tidak diterima control room. Sampaikan lewat radio kalau masih perlu.')
            : result === 'offline'
              ? tr('Belum ada koneksi. Login bisa setelah laporan ini terkirim.')
              : result === 'stuck'
                ? tr('Server belum bisa memproses laporan ini. Coba lagi sebentar lagi.')
                : tr('Sedang dikirim atas nama operator itu.')}
        </p>
      </div>
      <QueueList />
      {pending ? (
        <div className="flex flex-wrap gap-3">
          <Button size="touch" disabled={result === null} onClick={send}>
            {tr('Coba lagi')}
          </Button>
          {result === 'stuck' ? (
            <Button
              variant="secondary"
              size="touch"
              onClick={() =>
                void confirm({
                  title: tr('Hapus laporan yang belum terkirim?'),
                  message: tr('Control room tidak akan pernah menerimanya. Sampaikan dulu lewat radio.'),
                  confirmLabel: tr('Hapus dan lanjut login'),
                  destructive: true,
                }).then((yes) => {
                  if (yes) dropQueue()
                })
              }
            >
              {tr('Hapus dan lanjut login')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </main>
  )
}
