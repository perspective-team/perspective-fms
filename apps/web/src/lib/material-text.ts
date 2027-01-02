/** Teks pemakaian material, dipakai server (pesan 409) dan klien (tab Material). */
import { fmtNumber } from '@fms/domain'
import type { MaterialColor, MaterialDto, MaterialUsage } from '@fms/shared'
import { localized, tr } from '@/lib/i18n'

/** "2 fleet, 3 geofence, 1.240 ritase, target shift" (bagian yang 0 dibuang). */
export function usageText(u: MaterialUsage): string {
  const parts: string[] = []
  if (u.fleets > 0) parts.push(tr('{0} fleet', fmtNumber(u.fleets)))
  if (u.geofences > 0) parts.push(tr('{0} geofence', fmtNumber(u.geofences)))
  if (u.cycles > 0) parts.push(tr('{0} ritase', fmtNumber(u.cycles)))
  if (u.targets > 0) parts.push(tr('target shift'))
  return parts.join(', ')
}

/** Kolom "Dipakai di" daftar material. */
export function usedIn(m: MaterialDto): string {
  const u = m.usage
  if (u.fleets + u.geofences + u.cycles + u.targets === 0) return tr('Belum dipakai')
  // cuma dipakai target shift atau ritase lama: jangan tampilkan deretan angka nol
  if (u.fleets + u.geofences + u.cycles30d === 0) {
    const t = usageText(u)
    return t.charAt(0).toUpperCase() + t.slice(1)
  }
  return tr(
    '{0} fleet, {1} geofence, {2} ritase 30 hari',
    fmtNumber(u.fleets),
    fmtNumber(u.geofences),
    fmtNumber(u.cycles30d),
  )
}

export const MATERIAL_COLOR_NAME: Record<MaterialColor, string> = localized({
  'chart-1': 'Biru',
  'chart-2': 'Oranye',
  'chart-3': 'Hijau tosca',
  'chart-4': 'Kuning',
  'chart-5': 'Merah muda',
  'chart-6': 'Ungu',
})

/** Alasan jenis/satuan terkunci, atau null kalau belum terkunci. */
export function lockReason(u: MaterialUsage): string | null {
  if (u.cycles > 0) return tr('Sudah ada {0} ritase', fmtNumber(u.cycles))
  if (u.targets > 0) return tr('Sudah punya target shift')
  return null
}
