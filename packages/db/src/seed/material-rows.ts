/** Baris seed material + payload per model dari file master (profil komoditas, equipment-models.json). */
import type { PayloadRow } from '@fms/domain'
import {
  MATERIAL_COLORS,
  type MaterialColor,
  type MaterialKind,
  type MaterialUnit,
  unitAllowed,
} from '@fms/shared'
import type { EquipmentModel, MaterialProfile } from '@fms/shared/master'

export type MaterialSeedRow = {
  code: string
  name: string
  kind: MaterialKind
  unit: MaterialUnit
  densityTPerBcm: number | null
  color: MaterialColor
  sort: number
  isActive: boolean
}

/** Jenis dari `kind` material, kalau kosong dari waste_material / product_materials (sisanya BCM = waste). Urutan = posisi + 1. */
export function materialRowsFromProfile(profile: MaterialProfile): MaterialSeedRow[] {
  return profile.materials.map((m, i) => {
    const kind: MaterialKind =
      m.kind ??
      (m.code === profile.waste_material
        ? 'waste'
        : profile.product_materials.includes(m.code)
          ? 'product'
          : m.unit === 'BCM'
            ? 'waste'
            : 'product')
    if (!unitAllowed(kind, m.unit))
      throw new Error(`Material ${m.code}: jenis ${kind} tidak boleh bersatuan ${m.unit}`)
    return {
      code: m.code,
      name: m.name,
      kind,
      unit: m.unit,
      densityTPerBcm: m.density_t_per_bcm ?? null,
      color: MATERIAL_COLORS[i % MATERIAL_COLORS.length] as MaterialColor,
      sort: i + 1,
      isActive: true,
    }
  })
}

/** Payload nominal per model untuk material yang ada (payload > 0). */
export function payloadRowsFromModels(models: EquipmentModel[], codes: readonly string[]): PayloadRow[] {
  const known = new Set(codes)
  return models.flatMap((m) =>
    Object.entries(m.payload ?? {})
      .filter(([code, payload]) => known.has(code) && payload > 0)
      .map(([materialCode, payload]) => ({ modelId: m.id, materialCode, payload })),
  )
}
