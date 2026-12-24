'use client'

import type { Map as MlMap } from 'maplibre-gl'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useBrand } from '@/components/brand/brand-context'
import { PerspectiveMark } from '@/components/brand/logo'
import { api } from '@/lib/api'
import { tr } from '@/lib/i18n'
import { displayPos, useLive } from '@/lib/live/store'
import { siteKey, stripSite } from '@/lib/site-path'
import { useSiteRouter } from '@/lib/site-router'

/**
 * Tur otomatis (`/live?tour=1`, fitur C2) untuk rekam video sekitar 85 detik.
 * Urutan: overview site, terbang ke Pit Utara, ikuti DT-204 sampai ban pecah di KM 5 (SCN-01),
 * buka Alert Center, setujui saran dispatch (SCN-05), tampilkan Ringkasan, tutup dengan logo.
 * Skenario dijalankan lewat API demo (jalur asli). Status tur disimpan per tab supaya lanjut saat pindah halaman.
 */
const key = () => siteKey('fms.tour')

type TourState = { startedAt: number; next: number }
type Ctx = { router: ReturnType<typeof useSiteRouter>; map: () => MlMap | undefined }
/**
 * `run` mengembalikan false kalau prasyarat belum siap (misal peta belum ada): dicoba lagi tick berikutnya.
 * `needs` = skenario demo yang dipakai langkah ini; langkah dilewati kalau profil site aktif tidak punya skenario itu.
 */
type Step = {
  at: number
  needs?: string
  run: (c: Ctx) => boolean | undefined | Promise<boolean | undefined>
}

const post = (path: string, json?: unknown) => api(path, { method: 'POST', json }).catch(() => undefined)

/** Skenario profil aktif (dimuat di langkah pertama); null = belum dimuat, langkah tetap jalan. */
let scenarioIds: Set<string> | null = null

function fly(c: Ctx, id: string, zoom: number, duration: number) {
  const m = c.map()
  const p = displayPos(id)
  if (!m || !p) return false
  m.flyTo({ center: [p.lon, p.lat], zoom, duration, essential: true })
  return true
}

const STEPS: Step[] = [
  {
    at: 0,
    run: async (c) => {
      if (!c.map()) return false
      useLive.getState().select(null)
      const list = await api<{ id: string }[]>('/api/demo/scenarios').catch(() => null)
      scenarioIds = list ? new Set(list.map((s) => s.id)) : null
      await post('/api/demo/speed', { paused: false, speed: 1 })
      await post('/api/demo/reset')
      return true
    },
  },
  { at: 2_000, needs: 'SCN-01', run: () => void post('/api/demo/scenarios/SCN-01/run') },
  { at: 4_000, needs: 'SCN-01', run: (c) => fly(c, 'EX-02', 15.4, 4000) },
  {
    at: 11_000,
    needs: 'SCN-01',
    run: (c) => {
      if (!fly(c, 'DT-204', 16.2, 2500)) return false
      setTimeout(() => useLive.getState().select('DT-204', true), 2600)
      return true
    },
  },
  { at: 46_000, needs: 'SCN-01', run: () => void useLive.getState().setFollow(false) },
  { at: 50_000, run: (c) => void c.router.push('/alerts') },
  { at: 56_000, needs: 'SCN-05', run: () => void post('/api/demo/scenarios/SCN-05/run') },
  { at: 57_000, needs: 'SCN-05', run: (c) => void c.router.push('/dispatch') },
  {
    at: 63_000,
    needs: 'SCN-05',
    run: () => {
      const btn = [...document.querySelectorAll('button')].find((b) =>
        b.textContent?.includes(tr('Setujui saran')),
      )
      if (!btn) return false
      btn.click()
      return true
    },
  },
  { at: 70_000, run: (c) => void c.router.push('/overview') },
  {
    at: 79_000,
    run: () => {
      toast.dismiss()
      window.dispatchEvent(new Event('fms:tour-outro'))
      return true
    },
  },
  {
    at: 86_000,
    run: () => {
      sessionStorage.removeItem(key())
      delete document.documentElement.dataset.tour
      window.dispatchEvent(new Event('fms:tour-end'))
      return true
    },
  },
]

function read(): TourState | null {
  try {
    const raw = sessionStorage.getItem(key())
    return raw ? (JSON.parse(raw) as TourState) : null
  } catch {
    return null
  }
}

export function TourRunner() {
  const router = useSiteRouter()
  const brand = useBrand()
  const [outro, setOutro] = useState(false)

  useEffect(() => {
    const flag = new URLSearchParams(window.location.search).get('tour')
    if (flag === '1' && stripSite(window.location.pathname) === '/live') {
      sessionStorage.setItem(key(), JSON.stringify({ startedAt: Date.now(), next: 0 } satisfies TourState))
    } else if (flag === '0') sessionStorage.removeItem(key())
    if (!read()) return
    document.documentElement.dataset.tour = '1'

    const ctx: Ctx = { router, map: () => (window as unknown as { __fmsMap?: MlMap }).__fmsMap }
    let busy = false
    const tick = async () => {
      const s = read()
      if (!s || busy) return
      const step = STEPS[s.next]
      if (!step) return
      // tur dimulai saat langkah pertama berhasil (peta siap), bukan saat halaman dibuka
      const elapsed = Date.now() - s.startedAt
      if (elapsed < step.at) return
      busy = true
      try {
        const skip = step.needs !== undefined && scenarioIds !== null && !scenarioIds.has(step.needs)
        const ok = skip || (await step.run(ctx)) !== false
        // prasyarat tidak siap lebih dari 6 detik: lewati langkah supaya tur tidak macet
        if (ok || elapsed > step.at + 6_000) {
          const startedAt = s.next === 0 ? Date.now() : s.startedAt
          if (read()) sessionStorage.setItem(key(), JSON.stringify({ startedAt, next: s.next + 1 }))
        }
      } finally {
        busy = false
      }
    }
    const t = setInterval(() => void tick(), 200)
    const onOutro = () => setOutro(true)
    const onEnd = () => setOutro(false)
    window.addEventListener('fms:tour-outro', onOutro)
    window.addEventListener('fms:tour-end', onEnd)
    // halaman dibuka ulang di tengah outro
    const s = read()
    if (s && s.next > STEPS.length - 2) setOutro(true)
    return () => {
      clearInterval(t)
      window.removeEventListener('fms:tour-outro', onOutro)
      window.removeEventListener('fms:tour-end', onEnd)
    }
  }, [router])

  if (!outro) return null
  return (
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-5 bg-bg animate-in fade-in duration-700">
      <PerspectiveMark className="h-16" />
      <p className="stretch-wide text-kpi font-semibold text-ink">{brand.name}</p>
      <p className="text-section text-ink-2">
        {tr('Pantau, kendalikan, dan laporkan armada tambang dalam satu layar.')}
      </p>
    </div>
  )
}
