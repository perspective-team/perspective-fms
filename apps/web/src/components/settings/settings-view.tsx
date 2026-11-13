'use client'

import { fmtDateTime, fmtNumber, unitLabel } from '@fms/domain'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { RotateCcw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { PageBody, PageHeader } from '@/components/shell/page-header'
import { ErrorState, LoadingRows } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ApiError, api } from '@/lib/api'
import { localized, tr } from '@/lib/i18n'
import { useMaterials } from '@/lib/materials'
import { cn } from '@/lib/utils'
import { useSettingsTab } from './settings-tabs'

type Rules = {
  overspeed: { tolerance_kmh: number; min_duration_s: number }
  idle: { min_minutes: number }
  fuel: { standard_deviation_pct: number; refuel_reconciliation_pct: number }
  offline: { timeout_s: number }
}
type Settings = {
  defaults: { rules: Rules; targets: Record<string, number> }
  effective: { rules: Rules; targets: Record<string, number> }
  updatedAt: string | null
  updatedBy: string | null
}

type Field = {
  group: keyof Rules
  key: string
  label: string
  help: string
  unit: string
  min: number
  max: number
  step?: number
}

const SECTIONS: { title: string; description: string; fields: Field[] }[] = localized(
  localized(
    localized([
      {
        title: 'Overspeed',
        description: 'Kapan unit dianggap melanggar batas speed jalan atau zona.',
        fields: [
          {
            group: 'overspeed',
            key: 'tolerance_kmh',
            label: 'Toleransi',
            help: 'Speed di atas batas + toleransi baru dihitung pelanggaran.',
            unit: 'km/jam',
            min: 0,
            max: 15,
          },
          {
            group: 'overspeed',
            key: 'min_duration_s',
            label: 'Durasi minimum',
            help: 'Lebih singkat dari ini tidak dicatat (mis. lonjakan GPS).',
            unit: 'detik',
            min: 1,
            max: 60,
          },
        ],
      },
      {
        title: 'Idle',
        description: 'Mesin hidup tapi unit diam, di luar area front, disposal, dan fasilitas.',
        fields: [
          {
            group: 'idle',
            key: 'min_minutes',
            label: 'Ambang idle',
            help: 'Alert idle muncul setelah diam selama ini.',
            unit: 'menit',
            min: 1,
            max: 60,
          },
        ],
      },
      {
        title: 'Fuel',
        description: 'Ambang selisih untuk deteksi pemakaian dan pengisian yang janggal.',
        fields: [
          {
            group: 'fuel',
            key: 'standard_deviation_pct',
            label: 'Deviasi pemakaian',
            help: 'Pemakaian per jam di luar standar model lebih dari ini ditandai.',
            unit: '%',
            min: 1,
            max: 50,
          },
          {
            group: 'fuel',
            key: 'refuel_reconciliation_pct',
            label: 'Selisih refueling',
            help: 'Catatan fuelman beda dari flow meter lebih dari ini jadi alert.',
            unit: '%',
            min: 1,
            max: 30,
          },
        ],
      },
      {
        title: 'Offline',
        description: 'Unit dianggap offline kalau tidak kirim data selama ini.',
        fields: [
          {
            group: 'offline',
            key: 'timeout_s',
            label: 'Batas tanpa data',
            help: 'Data yang tertahan di perangkat tetap masuk saat sinyal pulih.',
            unit: 'detik',
            min: 15,
            max: 600,
          },
        ],
      },
    ]),
  ),
)

type Form = { rules: Record<string, Record<string, string>>; targets: Record<string, string> }

function toForm(s: { rules: Rules; targets: Record<string, number> }): Form {
  const rules: Form['rules'] = {}
  for (const [g, o] of Object.entries(s.rules)) {
    rules[g] = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)]))
  }
  return { rules, targets: Object.fromEntries(Object.entries(s.targets).map(([k, v]) => [k, String(v)])) }
}

function num(v: string | undefined) {
  return v === undefined || v.trim() === '' ? Number.NaN : Number(v.replace(',', '.'))
}

export function SettingsView({ nav }: { nav?: React.ReactNode }) {
  const qc = useQueryClient()
  // satu form untuk dua tab: isian tab lain tetap tersimpan saat pindah tab, tombol Simpan menyimpan semuanya
  const tab = useSettingsTab()
  const q = useQuery({ queryKey: ['settings'], queryFn: () => api<Settings>('/api/settings') })
  const mq = useMaterials()
  // baris target = material aktif urut sort; material nonaktif yang punya override tetap ikut terkirim apa adanya
  const targetRows = (mq.data?.materials ?? [])
    .filter((m) => m.isActive)
    .sort((a, b) => a.sort - b.sort || a.code.localeCompare(b.code))
  const [form, setForm] = useState<Form | null>(null)
  const [section, setSection] = useState(0)

  useEffect(() => {
    if (q.data) setForm(toForm(q.data.effective))
  }, [q.data])

  const errors: Record<string, string> = {}
  if (form) {
    for (const s of SECTIONS)
      for (const f of s.fields) {
        const v = num(form.rules[f.group]?.[f.key])
        if (Number.isNaN(v) || v < f.min || v > f.max)
          errors[`${f.group}.${f.key}`] = tr('{0} sampai {1}', f.min, f.max)
      }
    for (const [k, v] of Object.entries(form.targets)) {
      const n = num(v)
      if (Number.isNaN(n) || n < 0 || n > 1_000_000)
        errors[`targets.${k}`] = tr('Isi angka 0 sampai 1.000.000')
    }
  }

  const save = useMutation({
    mutationFn: (f: Form) =>
      api<Settings>('/api/settings', {
        method: 'PUT',
        json: {
          rules: Object.fromEntries(
            Object.entries(f.rules).map(([g, o]) => [
              g,
              Object.fromEntries(Object.entries(o).map(([k, v]) => [k, num(v)])),
            ]),
          ),
          targets: Object.fromEntries(Object.entries(f.targets).map(([k, v]) => [k, num(v)])),
        },
      }),
    onSuccess: (d) => {
      qc.setQueryData(['settings'], d)
      toast.success(tr('Pengaturan disimpan, langsung dipakai worker'))
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : tr('Gagal menyimpan pengaturan')),
  })

  const d = q.data
  const dirty = !!(form && d && JSON.stringify(form) !== JSON.stringify(toForm(d.effective)))
  const isDefault = !!(form && d && JSON.stringify(form) === JSON.stringify(toForm(d.defaults)))

  return (
    <PageBody className="max-w-5xl">
      <PageHeader
        title={tr('Pengaturan')}
        description={tr(
          'Aturan site untuk overspeed, idle, fuel, offline, dan target produksi. Perubahan langsung dipakai worker tanpa restart.',
        )}
        actions={
          d && form ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                disabled={isDefault}
                onClick={() => setForm(toForm(d.defaults))}
              >
                <RotateCcw />
                {tr('Kembalikan default')}
              </Button>
              <Button
                size="sm"
                disabled={!dirty || Object.keys(errors).length > 0 || save.isPending}
                onClick={() => save.mutate(form)}
              >
                {save.isPending ? tr('Menyimpan') : tr('Simpan')}
              </Button>
            </>
          ) : null
        }
      />
      {nav}
      {q.isPending || mq.isPending ? (
        <LoadingRows rows={8} />
      ) : q.isError || mq.isError ? (
        <ErrorState
          message={q.error?.message ?? mq.error?.message ?? tr('Pengaturan gagal dimuat')}
          onRetry={() => {
            void q.refetch()
            void mq.refetch()
          }}
        />
      ) : form && d ? (
        <div className="flex flex-col gap-4">
          {tab === 'rules' ? (
            <div className="grid items-start gap-4 md:grid-cols-[200px_1fr]">
              {/* satu bagian tampil sekaligus; isian bagian lain tetap di form yang sama */}
              <nav aria-label={tr('Bagian aturan alert')} className="flex gap-1 md:flex-col">
                {SECTIONS.map((s, i) => {
                  const keys = s.fields.map((f) => `${f.group}.${f.key}`)
                  const invalid = keys.some((k) => errors[k])
                  const edited = s.fields.some(
                    (f) =>
                      form.rules[f.group]?.[f.key] !==
                      String((d.effective.rules[f.group] as Record<string, number>)[f.key]),
                  )
                  return (
                    <button
                      key={s.fields[0]?.group}
                      type="button"
                      aria-pressed={section === i}
                      onClick={() => setSection(i)}
                      className={cn(
                        'flex h-8 items-center justify-between gap-2 rounded-control border px-3 text-left text-dense',
                        section === i
                          ? 'border-accent/60 bg-surface-3 text-ink'
                          : 'border-line text-ink-2 hover:bg-surface-2',
                      )}
                    >
                      {s.title}
                      {invalid ? (
                        <span className="text-label text-st-breakdown">{tr('Cek isian')}</span>
                      ) : edited ? (
                        <span className="text-label text-accent-text">{tr('Diubah')}</span>
                      ) : null}
                    </button>
                  )
                })}
              </nav>
              {SECTIONS.filter((_, i) => i === section).map((s) => (
                <section
                  key={s.fields[0]?.group}
                  className="rounded-control border border-line bg-surface-1"
                  aria-label={s.title}
                >
                  <header className="border-b border-line-subtle px-5 py-3">
                    <h2 className="text-section font-semibold text-ink">{s.title}</h2>
                    <p className="text-dense text-ink-2">{s.description}</p>
                  </header>
                  <div className="divide-y divide-line-subtle">
                    {s.fields.map((f) => {
                      const id = `${f.group}.${f.key}`
                      const def = (d.defaults.rules[f.group] as Record<string, number>)[f.key] ?? 0
                      const val = form.rules[f.group]?.[f.key] ?? ''
                      return (
                        <NumberRow
                          key={id}
                          id={id}
                          label={f.label}
                          help={f.help}
                          unit={f.unit}
                          value={val}
                          defaultText={`Default ${fmtNumber(def)} ${f.unit}`}
                          changed={num(val) !== def}
                          error={errors[id]}
                          onChange={(v) =>
                            setForm({
                              ...form,
                              rules: { ...form.rules, [f.group]: { ...form.rules[f.group], [f.key]: v } },
                            })
                          }
                        />
                      )
                    })}
                  </div>
                </section>
              ))}
            </div>
          ) : null}
          <section
            hidden={tab !== 'targets'}
            className="rounded-control border border-line bg-surface-1"
            aria-label={tr('Target produksi')}
          >
            <header className="border-b border-line-subtle px-5 py-3">
              <h2 className="text-section font-semibold text-ink">{tr('Target produksi per shift')}</h2>
              <p className="text-dense text-ink-2">
                {tr(
                  'Berlaku untuk shift berjalan dan shift berikutnya. Target shift yang sudah lewat tidak diubah.',
                )}
              </p>
            </header>
            <div className="divide-y divide-line-subtle">
              {targetRows.map((m) => {
                const k = m.code
                const unit = unitLabel(m.unit)
                const def = d.defaults.targets[k] ?? 0
                const val = form.targets[k] ?? '0'
                return (
                  <NumberRow
                    key={k}
                    id={`targets.${k}`}
                    label={m.name}
                    help={tr('Target per shift dalam {0}.', unit)}
                    unit={unit}
                    value={val}
                    defaultText={`Default ${fmtNumber(def)} ${unit}`}
                    changed={num(val) !== def}
                    error={errors[`targets.${k}`]}
                    wide
                    onChange={(v) => setForm({ ...form, targets: { ...form.targets, [k]: v } })}
                  />
                )
              })}
            </div>
            {targetRows.length === 0 ? (
              <p className="px-5 py-4 text-dense text-ink-2">
                {tr(
                  'Belum ada material aktif. Tambahkan atau aktifkan material di Master Data, tab Material.',
                )}
              </p>
            ) : null}
          </section>
          {d.updatedAt ? (
            <p className="text-label text-ink-3">
              {tr(
                'Terakhir diubah {0}{1}',
                fmtDateTime(d.updatedAt),
                d.updatedBy ? tr(' oleh {0}', d.updatedBy) : '',
              )}
            </p>
          ) : (
            <p className="text-label text-ink-3">{tr('Semua nilai masih default dari konfigurasi site.')}</p>
          )}
        </div>
      ) : null}
    </PageBody>
  )
}

function NumberRow(p: {
  id: string
  label: string
  help: string
  unit: string
  value: string
  defaultText: string
  changed: boolean
  error?: string
  wide?: boolean
  onChange: (v: string) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-4 px-5 py-3">
      <div className="min-w-0 flex-1">
        <label htmlFor={p.id} className="text-ui font-medium text-ink">
          {p.label}
        </label>
        <p className="text-dense text-ink-2">{p.help}</p>
      </div>
      <div className="flex flex-col items-end gap-1">
        <div className="flex items-center gap-2">
          <Input
            id={p.id}
            inputMode="decimal"
            value={p.value}
            aria-invalid={!!p.error}
            aria-describedby={`${p.id}-hint`}
            onChange={(e) => p.onChange(e.target.value.replace(/[^\d.,]/g, ''))}
            className={cn('text-right tabular-nums', p.wide ? 'w-32' : 'w-20')}
          />
          <span className="w-14 text-dense text-ink-2">{p.unit}</span>
        </div>
        <span id={`${p.id}-hint`} className={cn('text-label', p.error ? 'text-st-breakdown' : 'text-ink-3')}>
          {p.error ?? (p.changed ? tr('Diubah, {0}', p.defaultText.toLowerCase()) : p.defaultText)}
        </span>
      </div>
    </div>
  )
}
