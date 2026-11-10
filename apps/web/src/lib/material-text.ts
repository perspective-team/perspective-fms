/** Teks pemakaian material, dipakai server (pesan 409) dan klien (tab Material). */
import { fmtNumber } from '@fms/domain'
import type { MaterialUsage } from '@fms/shared'
import { tr } from '@/lib/i18n'

/** "2 fleet, 3 geofence, 1.240 ritase, target shift" (bagian yang 0 dibuang). */
export function usageText(u: MaterialUsage): string {
  const parts: string[] = []
  if (u.fleets > 0) parts.push(tr('{0} fleet', fmtNumber(u.fleets)))
  if (u.geofences > 0) parts.push(tr('{0} geofence', fmtNumber(u.geofences)))
  if (u.cycles > 0) parts.push(tr('{0} ritase', fmtNumber(u.cycles)))
  if (u.targets > 0) parts.push(tr('target shift'))
  return parts.join(', ')
}

/** Alasan jenis/satuan terkunci, atau null kalau belum terkunci. */
export function lockReason(u: MaterialUsage): string | null {
  if (u.cycles > 0) return tr('Sudah ada {0} ritase', fmtNumber(u.cycles))
  if (u.targets > 0) return tr('Sudah punya target shift')
  return null
}
