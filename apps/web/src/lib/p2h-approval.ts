/** Kontrak Approval P2H (halaman control room, tablet, dan softcopy QR). */
import type { ShiftCode } from '@fms/shared'
import { localized } from '@/lib/i18n'
import type { P2hItemAnswer } from '@/lib/p2h'

/** Isi beku satu P2H (`p2h_submission.form`): formulir yang diedit sesudahnya tidak mengubah dokumen lama. */
export type P2hForm = {
  title: string
  docNo: string | null
  revision: string | null
  items: P2hItemAnswer[]
  hm: number | null
  note: string | null
}

/** `cancelled` = sesi operator ditutup sebelum ada keputusan (tidak disimpan, dihitung dari sesinya). */
export type P2hStatus = 'pending' | 'approved' | 'rejected' | 'failed' | 'cancelled'

export const P2H_STATUS_LABEL: Record<P2hStatus, string> = localized({
  pending: 'Menunggu approval',
  approved: 'Disetujui',
  rejected: 'Ditolak',
  failed: 'Tidak lolos, breakdown',
  cancelled: 'Batal, operator keluar',
})

/** Kiriman terakhir sesi tablet (`state.p2h.approval`). */
export type P2hTabletApproval = {
  id: number
  status: Exclude<P2hStatus, 'cancelled'>
  submittedAt: string
  decidedByName: string | null
  decidedAt: string | null
  rejectReason: string | null
}

/** Satu baris `GET /api/p2h`. */
export type P2hRow = {
  id: number
  status: P2hStatus
  unitId: string
  operatorName: string
  shiftDate: string
  shiftCode: ShiftCode
  submittedAt: string
  /** jumlah poin rusak */
  findings: number
  /** jumlah jawaban bugar berisiko, null = form bugar belum diisi */
  fitRisks: number | null
  decidedByName: string | null
  decidedAt: string | null
  rejectReason: string | null
}

/** `risks`: kunci pertanyaan bugar yang dijawab berisiko */
export type P2hDetail = P2hRow & { form: P2hForm; risks: string[] | null }

/** Sudah bisa diputuskan: P2H dan form bugar dua-duanya terisi. */
export const isDecidable = (r: Pick<P2hRow, 'status' | 'fitRisks'>): boolean =>
  r.status === 'pending' && r.fitRisks !== null

/** Boleh disetujui sekaligus. Yang punya temuan atau jawaban bugar berisiko dibuka satu per satu. */
export const isClean = (r: Pick<P2hRow, 'status' | 'fitRisks' | 'findings'>): boolean =>
  r.status === 'pending' && r.fitRisks === 0 && r.findings === 0

/** Softcopy yang dibuka lewat QR, tanpa login: tanpa NIK dan tanpa form bugar. */
export type P2hDoc = {
  unitId: string
  operatorName: string
  shiftDate: string
  shiftCode: ShiftCode
  submittedAt: string
  approvedByName: string
  approvedAt: string
  sessionOpen: boolean
  form: P2hForm
}
