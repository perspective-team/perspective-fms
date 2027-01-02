'use client'

import { fmtDateTime } from '@fms/domain'
import { Hourglass } from 'lucide-react'
import { tr } from '@/lib/i18n'
import type { P2hTabletApproval } from '@/lib/p2h-approval'
import { useSitePath } from '@/lib/site-router'
import { cn } from '@/lib/utils'

/** Pengganti Arahan penugasan selama P2H belum disetujui. Bar atas dan bawah (Menu, Chat, Laporan Event) tetap bisa dipakai. */
export function P2hWaiting({ submittedAt, className }: { submittedAt: string | null; className?: string }) {
  return (
    <div
      className={cn(
        'fixed inset-x-0 top-14 bottom-24 flex items-center justify-center bg-bg/85 p-6 max-md:bottom-20 max-md:p-3',
        className,
      )}
    >
      <section
        role="status"
        aria-label={tr('Menunggu approval P2H')}
        className="flex w-full max-w-[720px] flex-col items-center gap-3 rounded-float border-2 border-accent-line bg-surface-1 p-8 text-center shadow-float max-md:p-4"
      >
        <Hourglass className="size-12 text-accent-text" aria-hidden />
        <h2 className="text-title font-semibold text-ink">{tr('Menunggu approval P2H')}</h2>
        <p className="text-section text-ink-2">
          {tr('P2H sudah terkirim ke control room. Unit tetap diam sampai disetujui.')}
        </p>
        {submittedAt ? (
          <p className="tabular text-section text-ink-2">{tr('Dikirim {0}', fmtDateTime(submittedAt))}</p>
        ) : null}
      </section>
    </div>
  )
}

/** QR softcopy P2H untuk di-scan orang di lapangan. */
export function P2hQr({ approval, unitId }: { approval: P2hTabletApproval; unitId: string }) {
  const path = useSitePath()
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto text-center">
      <p className="text-title font-semibold text-ink">
        {tr('P2H {0} disetujui {1}', unitId, approval.decidedByName ?? '-')}
      </p>
      <img
        src={path(`/api/tablet/p2h/qr?v=${approval.id}`)}
        alt={tr('QR softcopy P2H {0}', unitId)}
        className="aspect-square w-[min(60vh,80vw)] rounded-control"
      />
      <p className="text-section text-ink-2">
        {tr('Scan pakai kamera HP untuk melihat P2H ini. Bisa dibuka lagi dari Menu.')}
      </p>
      {approval.decidedAt ? (
        <p className="tabular text-dense text-ink-2">{fmtDateTime(approval.decidedAt)}</p>
      ) : null}
    </div>
  )
}
