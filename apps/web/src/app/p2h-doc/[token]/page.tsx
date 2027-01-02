import { fmtDateTime, fmtNumber, fmtWeekdayDate, SHIFT_NAMES } from '@fms/domain'
import { CircleCheck, CircleX } from 'lucide-react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Wordmark } from '@/components/brand/logo'
import { ChecklistTable } from '@/components/p2h/p2h-checklist'
import { tr, translate } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { applyRequestLocale, requestLocale } from '@/server/i18n'
import { P2H_TOKEN_RE } from '@/server/modules/p2h/p2h.schema'
import { doc } from '@/server/modules/p2h/p2h.service'
import { syncShiftSchedule } from '@/server/shift-schedule'
import { applyRequestSite } from '@/server/site-context'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: translate(await requestLocale(), 'Softcopy P2H'),
    robots: { index: false, follow: false },
    // alamat halaman ini = kuncinya, jangan ikut terkirim ke situs lain
    referrer: 'no-referrer',
  }
}

/** Softcopy P2H dari QR, tanpa login. Tanpa NIK dan tanpa form bugar: siapa pun yang scan bisa membacanya. */
export default async function P2hDocPage({ params }: { params: Promise<{ token: string }> }) {
  await applyRequestLocale()
  const { token } = await params
  if (!P2H_TOKEN_RE.test(token)) notFound()
  const site = await applyRequestSite()
  await syncShiftSchedule()
  const d = await doc(token)
  if (!d) notFound()
  const Icon = d.valid ? CircleCheck : CircleX
  const facts: [string, string][] = [
    ['Operator', d.operatorName],
    [tr('Disetujui oleh'), d.approvedByName],
    [tr('Waktu disetujui'), fmtDateTime(d.approvedAt)],
    [tr('P2H dikirim'), fmtDateTime(d.submittedAt)],
    [tr('HM awal'), d.form.hm === null ? '-' : fmtNumber(d.form.hm, 1)],
    [tr('Formulir'), [d.form.title, d.form.docNo, d.form.revision].filter(Boolean).join(', ')],
  ]
  return (
    <main className="mx-auto flex w-full max-w-[760px] flex-col gap-5 p-4 text-ink sm:p-8 print:p-0">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
        <Wordmark />
        <p className="text-dense text-ink-2">{site.name}</p>
      </header>

      <section className="flex flex-col gap-1">
        <p className="text-ui text-ink-2">{tr('Softcopy P2H')}</p>
        <h1 className="text-[2.5rem] leading-none font-bold">{d.unitId}</h1>
        <p className="text-section font-semibold">
          {fmtWeekdayDate(d.shiftDate)} {d.shiftDate.slice(0, 4)}, {tr(SHIFT_NAMES[d.shiftCode])}
        </p>
      </section>

      <div
        className={cn(
          'flex items-start gap-3 rounded-control border-2 p-4',
          d.valid ? 'border-st-operating bg-st-operating/10' : 'border-st-breakdown bg-st-breakdown/10',
        )}
      >
        <Icon
          className={cn('mt-0.5 size-6 shrink-0', d.valid ? 'text-st-operating' : 'text-st-breakdown')}
          aria-hidden
        />
        <p className="text-ui">
          <span className="block text-section font-semibold">
            {d.valid ? tr('Berlaku') : tr('Sudah tidak berlaku')}
          </span>
          {d.valid
            ? tr('P2H disetujui dan operator masih bertugas di unit ini.')
            : tr('Shift ini sudah selesai atau operatornya sudah keluar dari unit.')}
        </p>
      </div>

      <dl className="grid gap-x-6 gap-y-3 text-ui sm:grid-cols-2">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-label text-ink-2">{label}</dt>
            <dd className="tabular font-semibold">{value}</dd>
          </div>
        ))}
        {d.form.note ? (
          <div className="sm:col-span-2">
            <dt className="text-label text-ink-2">{tr('Catatan operator')}</dt>
            <dd>{d.form.note}</dd>
          </div>
        ) : null}
      </dl>

      <section aria-label={tr('Checklist P2H')} className="flex flex-col gap-2">
        <h2 className="text-ui font-semibold">{tr('Checklist P2H')}</h2>
        {/* kode bahaya cuma di poin rusak: "Stop operasi" di samping "Baik" bisa salah dibaca orang luar */}
        <ChecklistTable
          items={d.form.items.map((i) => (i.ok === false ? i : { ...i, code: null, action: null }))}
        />
      </section>
    </main>
  )
}
