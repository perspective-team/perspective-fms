/** Form material (dialog tab Material): isian teks mentah, parsing angka koma/titik, validasi pakai skema bersama. */
import {
  MATERIAL_MSG,
  type MaterialColor,
  type MaterialCreateInput,
  type MaterialDto,
  type MaterialKind,
  type MaterialPatchInput,
  type MaterialUnit,
  materialCreateSchema,
  materialPatchSchema,
  unitAllowed,
} from '@fms/shared'

export type MaterialForm = {
  code: string
  name: string
  kind: MaterialKind
  unit: MaterialUnit
  density: string
  color: MaterialColor
  sort: string
  payloads: Record<string, string>
}

export const CODE_TAKEN_MSG = 'Kode ini sudah dipakai material lain.'
export const SORT_MSG = 'Urutan bilangan bulat 0 sampai 999.'

export function emptyForm(nextSort: number, color: MaterialColor = 'chart-1'): MaterialForm {
  return {
    code: '',
    name: '',
    kind: 'product',
    unit: 'TON',
    density: '',
    color,
    sort: String(nextSort),
    payloads: {},
  }
}

/** Angka ke teks isian dengan koma desimal (ikut cara orang Indonesia mengetik). */
const toInput = (n: number) => String(n).replace('.', ',')

export function formFrom(m: MaterialDto): MaterialForm {
  return {
    code: m.code,
    name: m.name,
    kind: m.kind,
    unit: m.unit,
    density: m.densityTPerBcm == null ? '' : toInput(m.densityTPerBcm),
    color: m.color,
    sort: String(m.sort),
    payloads: Object.fromEntries(m.payloads.map((p) => [p.modelId, toInput(p.payload)])),
  }
}

/**
 * Angka desimal dari isian: koma atau titik sebagai pemisah desimal, tanpa pemisah ribuan.
 * Kosong -> undefined, salah (huruf, ribuan, desimal lebih dari `maxDecimals`, negatif) -> null.
 */
export function parseDecimalInput(s: string, maxDecimals = 2): number | null | undefined {
  const t = s.trim()
  if (t === '') return undefined
  const re = new RegExp(`^\\d+(?:[.,]\\d{1,${maxDecimals}})?$`)
  if (!re.test(t)) return null
  return Number(t.replace(',', '.'))
}

type Ctx = { mode: 'create' | 'edit'; existingCodes: string[]; truckModelIds: string[] }

export function validateMaterialForm(
  f: MaterialForm,
  ctx: Ctx,
): { input: MaterialCreateInput | MaterialPatchInput | null; errors: Record<string, string> } {
  const errors: Record<string, string> = {}

  const density = parseDecimalInput(f.density)
  if (density === null) errors.density = MATERIAL_MSG.density

  const sortText = f.sort.trim()
  const sort = /^\d{1,3}$/.test(sortText) ? Number(sortText) : null
  if (sort === null) errors.sort = SORT_MSG

  const payloads: { modelId: string; payload: number }[] = []
  for (const modelId of ctx.truckModelIds) {
    const v = parseDecimalInput(f.payloads[modelId] ?? '')
    if (v === undefined) continue
    if (v === null || v <= 0 || v > 500) errors[`payload.${modelId}`] = MATERIAL_MSG.payload
    else payloads.push({ modelId, payload: v })
  }

  if (!unitAllowed(f.kind, f.unit)) errors.unit = MATERIAL_MSG.unitKind

  const fields = {
    name: f.name,
    kind: f.kind,
    unit: f.unit,
    densityTPerBcm: density ?? null,
    color: f.color,
    sort: sort ?? 0,
    payloads,
  }
  const parsed =
    ctx.mode === 'create'
      ? materialCreateSchema.safeParse({ code: f.code, ...fields })
      : materialPatchSchema.safeParse(fields)
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const head = String(issue.path[0] ?? '')
      const key =
        head === 'densityTPerBcm'
          ? 'density'
          : head === 'payloads'
            ? `payload.${payloads[Number(issue.path[1])]?.modelId ?? ''}`
            : head
      if (key && !errors[key]) errors[key] = issue.message
    }
  }

  if (ctx.mode === 'create' && !errors.code) {
    const code = f.code.trim().toUpperCase()
    if (ctx.existingCodes.includes(code)) errors.code = CODE_TAKEN_MSG
  }

  if (Object.keys(errors).length > 0 || !parsed.success) return { input: null, errors }
  return { input: parsed.data, errors }
}
