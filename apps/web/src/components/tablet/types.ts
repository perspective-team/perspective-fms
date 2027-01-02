import type { P2hTemplate } from '@fms/db'
import type { RouteStep } from '@fms/domain'
import type { TabletAssignment, UnitLive } from '@fms/shared'
import type { OrderLite } from '@/lib/orders'
import type { P2hTabletApproval } from '@/lib/p2h-approval'

export type TabletMessage = {
  id: number
  conversationId: string
  senderKind: 'dispatcher' | 'operator' | 'system'
  senderName: string | null
  senderUnitId: string | null
  body: string
  quickCode: string | null
  createdAt: string
  readAt: string | null
}

export type TabletBreakdown = {
  id: number
  categoryName: string
  description: string | null
  status: 'reported' | 'acknowledged' | 'mechanic_dispatched' | 'in_repair' | 'resolved'
  locationLabel: string | null
  reportedAt: string
  assignedTo: string | null
}

export type TabletState = {
  now: string
  shift: {
    code: 'DS' | 'NS'
    name: string
    date: string
    theme: 'light' | 'dark'
    /** jam selesai shift milik sesi tablet ini (ISO) */
    endsAt: string
    /** zona waktu profil site (IANA, mis. Asia/Jayapura) dan labelnya (WIT); dipakai tablet Android */
    timeZone: string
    tzLabel: string
  }
  /** sesi operator yang sedang berjalan */
  session: {
    id: number
    loginAt: string
    hmStart: number | null
    unitKind: 'hauler' | 'loader' | 'support'
    /** unit pernah Operasi sejak login sesi ini */
    workStarted: boolean
  }
  unit: {
    id: string
    cls: string
    brand: string
    model: string
    icon: string
    fleetId: string | null
    payload: Record<string, number> | null
  } | null
  operator: {
    id: string
    name: string
    /** NIK, null = belum diisi di Master Data */
    employeeNo: string | null
    crew: string
    photoUpdatedAt: string | null
  } | null
  fleet: {
    id: string
    name: string
    loaderUnitId: string | null
    materialCode: string
    materialUnit: string
    loadName: string | null
    dumpName: string | null
    haul: { type: 'LineString'; coordinates: [number, number][] } | null
    ret: { type: 'LineString'; coordinates: [number, number][] } | null
    /** langkah pemandu arah rute haul / kembali (kosong = tanpa kartu arahan) */
    haulSteps: RouteStep[]
    retSteps: RouteStep[]
    calibration: { ritase_per_truck_per_shift?: number }
  } | null
  live: UnitLive | null
  /** ritase operator yang login di shift yang tampil (dipakai tablet Android; web memakai `ritaseToday`) */
  ritase: number
  /** ritase sehari produksi: operator (sehari dan shift ini) dan unit. `resetAt` = kapan diambil ulang */
  ritaseToday: {
    operatorDay: number
    operatorShift: number
    unitDay: number
    shiftDate: string
    shiftCode: 'DS' | 'NS'
    resetAt: string
  }
  /** `pinned` selalu paling atas, `uses` = jumlah dipakai unit ini 7 hari terakhir */
  delayCodes: { code: string; category: string; name: string; pinned: boolean; uses: number }[]
  quickMessages: { code: string; text: string }[]
  breakdownCategories: { code: string; name: string; icon: string }[]
  messages: TabletMessage[]
  broadcasts: TabletMessage[]
  breakdown: TabletBreakdown | null
  rules: { chatBlockOverKmh: number }
  orders: OrderLite[]
  /** rute dari perintah `follow_route` yang sedang berlaku (menggantikan rute fleet di peta) */
  orderRoute: {
    orderId: number
    routeId: string
    name: string
    destName: string | null
    geom: { type: 'LineString'; coordinates: [number, number][] }
    steps: RouteStep[]
  } | null
  /** isi kartu Arahan penugasan (fleet truk, fleet alat muat, tugas support, atau belum ada) */
  assignment: TabletAssignment
  /** P2H sesi ini sudah diisi, dan HM sistem sebagai isian awal kolom HM awal (operator boleh mengganti) */
  p2h: {
    done: boolean
    lastHm: number | null
    /** HM terakhir tercatat dari sesi lain, batas bawah HM awal ketikan */
    prevHm: number | null
    /** formulir kelas unit ini; null = alat diam tanpa formulir (cuma HM awal) atau P2H sudah diisi */
    template: P2hTemplate | null
    /** kiriman P2H terakhir sesi ini, null = belum kirim atau unit tanpa formulir */
    approval: P2hTabletApproval | null
  }
  /** form bugar selamat sesi ini sudah dikirim */
  fitCheck: { done: boolean }
  /** fleet id ke kode excavator */
  loaders: Record<string, string>
}
