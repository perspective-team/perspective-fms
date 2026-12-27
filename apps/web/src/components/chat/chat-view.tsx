'use client'

import { fmtDateShort, fmtTime, fmtTimeSec } from '@fms/domain'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, CheckCheck, Megaphone, MessageSquare, Send } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { SearchInput } from '@/components/shell/search-input'
import { EmptyState, ErrorState, LoadingRows, Skeleton } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { SearchSelect } from '@/components/ui/search-select'
import { ApiError, api } from '@/lib/api'
import { useDraftId } from '@/lib/client-id'
import { localized, tr } from '@/lib/i18n'
import { siteNow, useUnits } from '@/lib/live/store'
import { useFleets } from '@/lib/queries'
import { failed } from '@/lib/query-client'
import { useReadOnly } from '@/lib/read-only'
import { useSiteRouter } from '@/lib/site-router'
import { cn } from '@/lib/utils'

type Conversation = {
  id: string
  kind: 'unit' | 'broadcast'
  unitId: string | null
  fleetId: string | null
  title: string
  lastMessageAt: string | null
  lastBody: string | null
  lastSenderKind: string | null
  unread: number
}

type Message = {
  id: number
  conversationId: string
  senderKind: 'dispatcher' | 'operator' | 'system'
  senderUserId: string | null
  senderUnitId: string | null
  senderName: string | null
  body: string
  quickCode: string | null
  createdAt: string
  readAt: string | null
}

type Quick = Record<string, { code: string; text: string }[]>

type Tab = 'latest' | 'unit' | 'broadcast'
const TABS: { key: Tab; label: string }[] = localized(
  localized(
    localized([
      { key: 'latest', label: 'Terbaru' },
      { key: 'unit', label: 'Chat' },
      { key: 'broadcast', label: 'Broadcast' },
    ]),
  ),
)

function fillTemplate(text: string, vars: Record<string, string>) {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m)
}

export function ChatView() {
  const params = useSearchParams()
  const router = useSiteRouter()
  const qc = useQueryClient()
  const selected = params.get('c') ?? (params.get('unit') ? `unit:${params.get('unit')}` : null)
  const [q, setQ] = useState('')
  const [tab, setTab] = useState<Tab>('latest')

  const convs = useQuery({
    queryKey: ['conversations'],
    queryFn: () => api<Conversation[]>('/api/conversations'),
  })
  const quick = useQuery({
    queryKey: ['quick-messages'],
    queryFn: () => api<Quick>('/api/master/quick-messages'),
    staleTime: Number.POSITIVE_INFINITY,
  })

  // pesan baru / status dibaca dari SSE
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<Message & { kind?: string; ids?: number[]; readAt?: string }>).detail
      const conv = d.conversationId
      if (d.kind === 'read') {
        qc.setQueryData<Message[]>(['messages', conv], (old) =>
          old?.map((m) => (d.ids?.includes(m.id) ? { ...m, readAt: d.readAt ?? m.readAt } : m)),
        )
      } else {
        qc.setQueryData<Message[]>(['messages', conv], (old) =>
          old && !old.some((m) => m.id === d.id) ? [...old, d] : old,
        )
      }
    }
    window.addEventListener('fms:message', on)
    return () => window.removeEventListener('fms:message', on)
  }, [qc])

  const list = useMemo(() => {
    const needle = q.trim().toUpperCase()
    const found = (convs.data ?? []).filter(
      (c) => !needle || c.title.toUpperCase().includes(needle) || c.id.toUpperCase().includes(needle),
    )
    if (tab !== 'latest') return found.filter((c) => c.kind === tab)
    // Terbaru: chat dan broadcast campur, yang punya pesan saja, terbaru di atas
    return found
      .filter((c) => c.lastMessageAt)
      .sort((a, b) => (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? ''))
  }, [convs.data, q, tab])

  const open = (id: string) => router.replace(`/chat?c=${encodeURIComponent(id)}`, { scroll: false })

  return (
    <div className="grid h-[calc(100dvh-52px)] min-h-0 grid-cols-[320px_1fr]">
      <aside
        aria-label={tr('Percakapan')}
        className="flex min-h-0 flex-col border-r border-line bg-surface-1"
      >
        <div className="flex flex-col gap-2 border-b border-line p-3">
          <h1 className="text-title font-semibold text-ink">{tr('Komunikasi')}</h1>
          <SearchInput
            value={q}
            onChange={setQ}
            placeholder={tr('Cari unit atau kanal')}
            className="sm:w-full"
          />
          <div role="tablist" aria-label={tr('Jenis percakapan')} className="flex gap-1">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={cn(
                  'h-8 flex-1 rounded-control border px-3 text-dense',
                  tab === t.key
                    ? 'border-accent-line/60 bg-surface-3 text-ink'
                    : 'border-line text-ink-2 hover:bg-surface-2',
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
        {convs.isPending ? (
          <div className="p-3">
            <LoadingRows rows={8} />
          </div>
        ) : failed(convs) ? (
          <div className="p-3">
            <ErrorState message={convs.error.message} onRetry={() => void convs.refetch()} />
          </div>
        ) : list.length === 0 ? (
          <p className="p-3 text-dense text-ink-2">
            {q.trim() ? tr('Tidak ada percakapan yang cocok.') : tr('Belum ada pesan')}
          </p>
        ) : (
          <ul className="min-h-0 flex-1 divide-y divide-line-subtle overflow-y-auto">
            {list.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => open(c.id)}
                  aria-current={selected === c.id ? 'true' : undefined}
                  className={cn(
                    'grid w-full grid-cols-[20px_1fr_auto] items-start gap-2.5 px-3 py-2.5 text-left hover:bg-surface-2',
                    selected === c.id && 'bg-surface-3',
                  )}
                >
                  {c.kind === 'broadcast' ? (
                    <Megaphone className="mt-0.5 size-4 text-accent-text" aria-hidden />
                  ) : (
                    <MessageSquare className="mt-0.5 size-4 text-ink-3" aria-hidden />
                  )}
                  <span className="flex min-w-0 flex-col">
                    <span className="text-dense font-semibold text-ink">
                      {c.kind === 'broadcast' ? `Broadcast ${c.title}` : c.title}
                    </span>
                    <span className="truncate text-label text-ink-2">
                      {c.lastBody ?? tr('Belum ada pesan')}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1">
                    {c.lastMessageAt ? (
                      <time className="tabular text-label text-ink-3">{fmtTimeSec(c.lastMessageAt)}</time>
                    ) : null}
                    {c.unread > 0 ? (
                      <span className="tabular min-w-5 rounded-full bg-accent px-1.5 text-center text-label font-semibold text-accent-ink">
                        {c.unread}
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>
      {selected ? (
        <Thread
          key={selected}
          id={selected}
          quick={quick.data}
          conv={convs.data?.find((c) => c.id === selected)}
        />
      ) : (
        <div className="p-6">
          <EmptyState
            icon={MessageSquare}
            title={tr('Pilih percakapan')}
            description={tr(
              'Pilih unit untuk chat dua arah dengan operator, atau kanal broadcast untuk kirim info ke semua unit atau satu fleet.',
            )}
          />
        </div>
      )}
    </div>
  )
}

/** memo: header thread ikut update posisi unit tiap tick, daftar pesan tidak perlu ikut render ulang (#52) */
const MessageList = memo(function MessageList({
  list,
  isBroadcast,
}: {
  list: Message[]
  isBroadcast: boolean
}) {
  return (
    <ol className="flex flex-col gap-2">
      {list.map((m, i) => {
        const mine = m.senderKind === 'dispatcher'
        const prev = list[i - 1]
        const newDay = !prev || fmtDateShort(prev.createdAt) !== fmtDateShort(m.createdAt)
        return (
          <li key={m.id} className="flex flex-col">
            {newDay ? (
              <p className="my-2 self-center text-label text-ink-3">{fmtDateShort(m.createdAt)}</p>
            ) : null}
            <div
              className={cn(
                'max-w-[70%] rounded-float border px-3 py-2',
                mine ? 'self-end border-line bg-surface-3' : 'self-start border-line bg-surface-1',
              )}
            >
              <p className="text-label text-ink-2">
                {mine ? (m.senderName ?? 'Control room') : (m.senderName ?? m.senderUnitId)}
              </p>
              <p className="text-ui text-ink">{m.body}</p>
              <p className="mt-0.5 flex items-center justify-end gap-1 text-label text-ink-3">
                <time className="tabular">{fmtTimeSec(m.createdAt)}</time>
                {mine && !isBroadcast ? (
                  m.readAt ? (
                    <span className="inline-flex items-center gap-0.5 text-st-operating">
                      <CheckCheck className="size-3.5" aria-hidden /> {tr('Dibaca')}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-0.5">
                      <Check className="size-3.5" aria-hidden /> {tr('Terkirim')}
                    </span>
                  )
                ) : null}
              </p>
            </div>
          </li>
        )
      })}
    </ol>
  )
})

function Thread({
  id,
  quick,
  conv,
}: {
  id: string
  quick: Quick | undefined
  conv: Conversation | undefined
}) {
  const qc = useQueryClient()
  const readOnly = useReadOnly()
  const isBroadcast = id.startsWith('broadcast:')
  const unitId = id.startsWith('unit:') ? id.slice(5) : null
  const unit = useUnits((s) => (unitId ? s.units[unitId] : undefined))
  const fleets = useFleets()
  const [text, setText] = useState('')
  const [pickedLoader, setLoader] = useState<string | null>(null)
  const [jam, setJam] = useState('')
  // isian {loader} = tujuan fleet aktif (nama fleet, excavator tidak dipantau); bawaan = fleet unit yang diajak chat
  const ownLoader = fleets.data?.find((f) => f.id === unit?.fl)?.name ?? null
  const loaderOptions = useMemo(
    () =>
      [
        ...new Set([
          ...(fleets.data ?? []).filter((f) => f.isActive).map((f) => f.name),
          ...(ownLoader ? [ownLoader] : []),
        ]),
      ].sort(),
    [fleets.data, ownLoader],
  )
  const loader = pickedLoader ?? ownLoader ?? loaderOptions[0] ?? null
  const endRef = useRef<HTMLDivElement>(null)

  const messages = useQuery({
    queryKey: ['messages', id],
    queryFn: () => api<Message[]>(`/api/conversations/${encodeURIComponent(id)}/messages`),
  })

  // tandai pesan operator dibaca saat thread terbuka
  useEffect(() => {
    if (readOnly || !unitId || !messages.data?.some((m) => m.senderKind === 'operator' && !m.readAt)) return
    void api(`/api/conversations/${encodeURIComponent(id)}/read`, { method: 'POST' }).then(() =>
      qc.invalidateQueries({ queryKey: ['conversations'] }),
    )
  }, [id, unitId, messages.data, qc, readOnly])

  // biome-ignore lint/correctness/useExhaustiveDependencies: gulir saat jumlah pesan berubah
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.data?.length])

  const draft = useDraftId()
  const send = useMutation({
    mutationFn: (v: { body: string; quickCode: string | null }) => {
      // kirim ulang setelah respons hilang: id sama, server tidak menggandakan pesan/broadcast
      const json = { ...v, clientId: draft.idFor(`${id}|${v.quickCode ?? ''}|${v.body}`) }
      return isBroadcast
        ? api('/api/broadcast', { method: 'POST', json: { ...json, target: id.slice(10) } })
        : api(`/api/conversations/${encodeURIComponent(id)}/messages`, { method: 'POST', json })
    },
    onSuccess: () => {
      draft.sent()
      setText('')
      void qc.invalidateQueries({ queryKey: ['messages', id] })
      void qc.invalidateQueries({ queryKey: ['conversations'] })
      toast.success(
        isBroadcast
          ? tr('Broadcast terkirim ke {0}', conv?.title ?? tr('semua unit'))
          : tr('Pesan terkirim ke {0}', unitId),
      )
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : tr('Pesan belum terkirim. Coba lagi.')),
  })

  const vars = {
    loader: loader ?? tr('alat muat'),
    lokasi: unit?.loc ?? tr('lokasi unit'),
    jam: jam || fmtTime(new Date(siteNow().getTime() + 30 * 60_000)),
  }
  const templates = isBroadcast ? (quick?.broadcast ?? []) : (quick?.dispatcher_to_operator ?? [])
  const usesLoader = templates.some((t) => t.text.includes('{loader}'))
  const usesJam = templates.some((t) => t.text.includes('{jam}'))

  return (
    <section aria-label={tr('Percakapan {0}', conv?.title ?? id)} className="flex min-h-0 flex-col bg-bg">
      <header className="flex items-center gap-3 border-b border-line bg-surface-1 px-5 py-3">
        <div className="flex flex-col">
          <h2 className="text-section font-semibold text-ink">
            {isBroadcast ? `Broadcast ${conv?.title ?? ''}` : unitId}
          </h2>
          <p className="text-label text-ink-2">
            {isBroadcast
              ? tr('Tampil sebagai banner di tablet sasaran sampai operator menekan Mengerti.')
              : unit
                ? `${unit.loc ?? ''}${unit.spd > 5 ? tr(', sedang jalan {0} km/jam', unit.spd) : ''}`
                : tr('Belum ada data live')}
          </p>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {messages.isPending ? (
          <Skeleton className="h-40" />
        ) : failed(messages) ? (
          <ErrorState message={messages.error.message} onRetry={() => void messages.refetch()} />
        ) : messages.data.length === 0 ? (
          <p className="text-ui text-ink-2">
            {isBroadcast
              ? tr('Belum ada broadcast di kanal ini.')
              : readOnly
                ? tr('Belum ada pesan')
                : tr('Belum ada pesan dengan {0}. Kirim pesan cepat di bawah.', unitId)}
          </p>
        ) : (
          <MessageList list={messages.data} isBroadcast={isBroadcast} />
        )}
        <div ref={endRef} />
      </div>

      {readOnly ? null : (
        <footer className="flex flex-col gap-2 border-t border-line bg-surface-1 p-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {templates.map((t) => (
              <button
                key={t.code}
                type="button"
                onClick={() => send.mutate({ body: fillTemplate(t.text, vars), quickCode: t.code })}
                disabled={send.isPending}
                title={fillTemplate(t.text, vars)}
                className="max-w-[320px] truncate rounded-control border border-line px-2.5 py-1 text-left text-label text-ink hover:bg-surface-2 disabled:opacity-50"
              >
                {fillTemplate(t.text, vars)}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-label text-ink-2">
            {usesLoader && loader ? (
              <div className="flex items-center gap-1.5">
                {tr('Fleet untuk pesan cepat')}
                <SearchSelect
                  aria-label={tr('Fleet untuk pesan cepat')}
                  value={loader}
                  onChange={setLoader}
                  className="h-7 w-auto min-w-32 text-label"
                  options={loaderOptions.map((l) => ({
                    value: l,
                    label: l === ownLoader ? tr('{0} (fleet unit ini)', l) : l,
                  }))}
                />
              </div>
            ) : null}
            {usesJam ? (
              <label className="flex items-center gap-1.5">
                {tr('Jam untuk pesan cepat')}
                <input
                  value={jam}
                  onChange={(e) => setJam(e.target.value)}
                  placeholder={vars.jam}
                  aria-describedby="chat-jam-hint"
                  className="h-7 w-20 rounded-control border border-line bg-surface-2 px-1.5 text-ink"
                />
                <span id="chat-jam-hint" className="text-ink-3">
                  {tr('kosong = 30 menit dari sekarang')}
                </span>
              </label>
            ) : null}
            {isBroadcast && fleets.data ? <span>{tr('Sasaran: {0}', conv?.title)}</span> : null}
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (text.trim()) send.mutate({ body: text.trim(), quickCode: null })
            }}
          >
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={isBroadcast ? tr('Tulis broadcast') : tr('Tulis pesan ke {0}', unitId)}
              aria-label={tr('Isi pesan')}
              maxLength={500}
              className="h-9 flex-1 rounded-control border border-line bg-surface-2 px-3 text-ui text-ink placeholder:text-ink-3"
            />
            <Button type="submit" disabled={!text.trim() || send.isPending}>
              <Send /> {isBroadcast ? tr('Kirim broadcast') : tr('Kirim pesan')}
            </Button>
          </form>
        </footer>
      )}
    </section>
  )
}
