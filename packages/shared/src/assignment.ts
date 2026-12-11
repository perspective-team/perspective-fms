/** Jenis penugasan yang tampil di kartu Arahan penugasan tablet. */
export const ASSIGNMENT_KINDS = ['fleet', 'loader', 'support', 'none'] as const
export type AssignmentKind = (typeof ASSIGNMENT_KINDS)[number]

/** Penugasan unit untuk tablet (`state.assignment`). */
export type TabletAssignment = {
  kind: AssignmentKind
  fleetId: string | null
  fleetName: string | null
  loader: { unitId: string; operatorName: string | null } | null
  load: { id: string; name: string } | null
  dump: { id: string; name: string } | null
  material: { code: string; name: string; unit: string } | null
  target: { ritase?: number; production?: number; unit?: string } | null
  trucks?: string[]
  task?: string
  assignedBy: { id: string; name: string } | null
  assignedAt: string | null
  acknowledgedAt: string | null
  /** dump truck: titik buang diubah lewat Assign (bukan titik buang fleet) */
  dumpOverridden?: boolean
  /** dump truck: perintah Next to dump / Next to load yang menunggu muat/buang berikutnya */
  pending?: PendingAssign | null
}

/**
 * Perintah Assign yang belum berlaku (`sent`, atau `in_progress` menunggu muat/buang berikutnya).
 * `dumpName` untuk next_dump, `loaderUnitId` + `fleetName` untuk next_load.
 */
export type PendingAssign = {
  id: number
  kind: 'next_dump' | 'next_load'
  status: string
  dumpName: string | null
  loaderUnitId: string | null
  fleetName: string | null
}
