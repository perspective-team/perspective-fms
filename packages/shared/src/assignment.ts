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
}
