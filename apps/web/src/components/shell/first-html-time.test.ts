// HTML pertama dirender di server tanpa tahu zona site: jam dan tanggal baru muncul sesudah mount.
import { setSiteTimeZone, siteTimeZone } from '@fms/domain'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { AttendanceView } from '@/components/attendance/attendance-view'
import { CameraScreen } from '@/components/cameras/camera-screen'
import { PeriodRange } from './period-range'
import { SiteTimeZoneSync } from './site-tz-sync'

vi.mock('next/navigation', () => ({
  usePathname: () => '/wbn/attendance',
  useRouter: () => ({}),
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@tanstack/react-query', async (orig) => ({
  ...(await orig<object>()),
  useQuery: () => ({ isPending: true }),
  useQueryClient: () => ({}),
}))

const TIME = /\d{1,2}[.:]\d{2}|\b20\d{2}\b|WI(?:B|T|TA)\b/

afterEach(() => setSiteTimeZone('Asia/Makassar'))

it('SiteTimeZoneSync tidak mengubah zona proses server', () => {
  renderToStaticMarkup(createElement(SiteTimeZoneSync, { siteTz: 'Asia/Jayapura' }))
  expect(siteTimeZone()).toBe('Asia/Makassar')
})

it('kamera, rentang waktu, dan kehadiran tanpa jam atau tanggal di HTML server', () => {
  const cam = { id: 'CAM-1', name: 'Uji', kind: 'cctv' }
  const from = new Date('2026-12-01T00:00:00Z')
  const html = [
    createElement(CameraScreen, { c: { ...cam, video: null } }),
    createElement(CameraScreen, { c: { ...cam, video: '/media/x.mp4' } }),
    createElement(PeriodRange, { value: { preset: 'custom', from, to: new Date() }, onChange: () => {} }),
    createElement(AttendanceView, { key: 1 }),
  ].map((el) => renderToStaticMarkup(el).replace(/<svg\b.*?<\/svg>|class="[^"]*"/gs, ''))
  for (const h of html) expect(h).not.toMatch(TIME)
})
