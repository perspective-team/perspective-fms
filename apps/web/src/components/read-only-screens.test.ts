// Role yang cuma melihat (owner) bisa diberi menu tambahan lewat Hak akses: layarnya tampil, tombol ubahnya tidak.
// HTML server saja (tanpa browser), data dari cache. Pengaturan tidak ikut: isiannya baru ada sesudah useEffect.
import type { MaterialDto } from '@fms/shared'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { type ComponentProps, createElement, type FunctionComponent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { ReadOnlyProvider } from '@/lib/read-only'
import { ChatView } from './chat/chat-view'
import { CutoverView } from './cutover/cutover-view'
import { DispatchBoard } from './dispatch/dispatch-board'
import { FleetSetting } from './dispatch/fleet-setting'
import { MasterView } from './master/master-view'
import { MaterialTab } from './master/material-tab'
import { HaulPlanSection } from './settings/haul-plan-section'
import { ShiftsView } from './shifts/shifts-view'

vi.mock('next/navigation', () => ({
  usePathname: () => '/bka/dispatch',
  useRouter: () => ({ push() {}, replace() {}, refresh() {} }),
  useSearchParams: () => new URLSearchParams('c=unit:DT-101'),
  useParams: () => ({}),
}))

const calibration = { load_min: 3, cycle_time_min_no_queue: 20, truck_model: 'HD785' }
const fleet = (id: string, isActive: boolean) => ({
  id,
  name: `Fleet ${id}`,
  isActive,
  materialCode: 'OB',
  materialName: 'Overburden',
  materialUnit: 'bcm',
  loadGeofenceId: 'GF-L1',
  loadName: 'Front 1',
  dumpGeofenceId: 'GF-D1',
  dumpName: 'Disposal 1',
  haulKm: 2,
  calibration,
  truckIds: ['DT-101'],
  mfPlan: 1,
  seed: false,
  deleteBlock: null,
  updatedAt: '2026-12-25T00:00:00.000Z',
  updatedByName: null,
})
const figures = { F1: { mf: 1, queueMin: 0, prodPerHour: 1 }, F2: { mf: 1, queueMin: 0, prodPerHour: 1 } }
const material: MaterialDto = {
  code: 'OB',
  name: 'Overburden',
  kind: 'waste',
  unit: 'BCM',
  densityTPerBcm: 2,
  color: 'chart-1',
  sort: 1,
  isActive: true,
  updatedAt: null,
  updatedBy: null,
  payloads: [],
  usage: { fleets: 0, activeFleetIds: [], geofences: 0, cycles: 0, cycles30d: 0, targets: 0 },
}
const version = {
  dsStart: '06:00',
  nsStart: '18:00',
  dsIshomaStart: '12:00',
  nsIshomaStart: '00:00',
  createdByName: null,
  createdAt: '2026-12-20T00:00:00.000Z',
  cancelledAt: null,
  cancelledByName: null,
}

const cutoverShift = {
  shiftDate: '2026-12-25',
  shiftCode: 'DS',
  name: 'Shift Siang',
  start: '2026-12-24T22:00:00.000Z',
  end: '2026-12-25T10:00:00.000Z',
  ended: true,
  closedAt: null,
  closedBy: null,
}

const DATA: [string[], unknown][] = [
  [['cutover', 'shifts'], { shifts: [cutoverShift], canReopen: true }],
  [
    ['cutover', 'overview', '2026-12-25:DS'],
    {
      units: [{ unitId: 'DT-101', cls: 'dump_truck', fuelL: 100, operatingS: 3600, idleS: 0, breakdownS: 0 }],
      trips: [],
      sessions: [],
      history: [],
    },
  ],
  [['materials'], { materials: [material], truckModels: [] }],
  [
    ['fleet-setting'],
    {
      fleets: [fleet('F1', true)],
      fronts: [],
      dumps: [],
      trucks: [],
      materials: [],
      moves: [],
      maxTrucks: 60,
    },
  ],
  [
    ['dispatch'],
    {
      now: '2026-12-25T00:00:00.000Z',
      fleets: [fleet('F1', true), fleet('F2', false), fleet('F3', true)],
      trucks: [
        { id: 'DT-101', modelId: 'HD785', fleetId: 'F1', crewAName: null, crewBName: null, session: null },
      ],
      orders: [],
      moves: [],
      suggestions: [
        {
          id: 1,
          fromFleetId: 'F1',
          toFleetId: 'F2',
          unitIds: ['DT-101'],
          reason: 'Pindahkan DT-101',
          expected: { before: figures, after: figures, gain_per_hour: 1, gain_per_shift: 9, unit: 'BCM' },
        },
      ],
      maxTrucks: 60,
    },
  ],
  [
    ['haul-plans'],
    [
      {
        group: 'internal',
        month: '2026-01',
        productionTon: 100,
        updatedAt: '2026-12-25T00:00:00.000Z',
        updatedBy: null,
      },
    ],
  ],
  [['conversations'], []],
  [['messages', 'unit:DT-101'], []],
  [
    ['quick-messages'],
    { dispatcher_to_operator: [{ code: 'Q1', text: 'Hati-hati di jalan' }], broadcast: [], operator: [] },
  ],
  [
    ['shifts'],
    {
      now: '2026-12-25T00:00:00.000Z',
      ishomaWindowMin: 90,
      ishoma: { durationMin: 45, groups: 2 },
      versions: [
        {
          ...version,
          id: 2,
          status: 'scheduled',
          dsStart: '07:00',
          transitionStart: '2026-12-26T10:00:00.000Z',
          effectiveFrom: '2026-12-26T23:00:00.000Z',
        },
        { ...version, id: 1, status: 'active', transitionStart: null, effectiveFrom: null },
      ],
    },
  ],
  [
    ['master'],
    {
      units: [
        { id: 'DT-101', modelId: 'HD785', cls: 'dump_truck', isActive: true, devices: {}, fleetId: 'F1' },
      ],
      operators: [],
      roads: [],
      geofences: [],
      delayCodes: [],
      quickMessages: [],
      models: [],
    },
  ],
]

function html(screen: FunctionComponent, readOnly: boolean) {
  const client = new QueryClient()
  for (const [key, data] of DATA) client.setQueryData(key, data)
  const props = { value: readOnly } as ComponentProps<typeof ReadOnlyProvider>
  const page = createElement(ReadOnlyProvider, props, createElement(screen))
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, page))
}

describe.each<[string, FunctionComponent, string, string[]]>([
  [
    'Papan Dispatch',
    DispatchBoard,
    'DT-101',
    [
      'Setujui saran',
      'Abaikan',
      'Aktifkan fleet',
      'Nonaktifkan fleet',
      'Perintah untuk DT-101',
      'draggable="true"',
    ],
  ],
  ['Setting fleet', FleetSetting, 'Fleet F1', ['Import Excel', 'Fleet baru', 'Ubah Fleet F1']],
  // tombolnya didahului ikon; judul halaman juga memakai kata `tutup shift`
  ['Cutover', CutoverView, 'DT-101', ['</svg> Tutup shift', 'Ubah fuel DT-101']],
  ['Plan bulanan', HaulPlanSection, '2026-01', ['Import Excel']],
  ['Komunikasi', ChatView, 'DT-101', ['Hati-hati di jalan', 'Kirim pesan']],
  ['Jam shift', ShiftsView, 'Riwayat', ['Batalkan perubahan', 'Ubah jadwal']],
  ['Master Data', MasterView, 'DT-101', ['Tambah unit', 'Ubah', 'Hapus']],
  ['Material', MaterialTab, 'Overburden', ['Tambah material', 'Ubah', 'Hapus']],
])('%s', (_name, screen, content, controls) => {
  it('role biasa melihat tombol ubah', () => {
    const page = html(screen, false)
    for (const c of [content, ...controls]) expect(page).toContain(c)
  })
  it('role cuma melihat: isinya tampil, tombol ubahnya tidak', () => {
    const page = html(screen, true)
    expect(page).toContain(content)
    for (const c of controls) expect(page).not.toContain(c)
  })
})
