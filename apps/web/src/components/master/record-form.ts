import type { z } from 'zod'

/** Satu isian dialog Master Data. Nilai form selalu string; `toBody` mengubahnya sesuai tipe. */
export type FieldDef = {
  key: string
  label: string
  /** boolean: pilihan Ya/Tidak (nilai form 'true'/'false', dikirim sebagai boolean) */
  type: 'text' | 'number' | 'select' | 'date' | 'pin' | 'boolean'
  required?: boolean
  options?: { value: string; label: string }[]
  hint?: string
  /** kunci record: diisi saat tambah, terkunci saat ubah */
  isKey?: boolean
  upper?: boolean
  maxLength?: number
  placeholder?: string
}

export type FormValues = Record<string, string>

/**
 * Nilai form jadi body API. Kosong: wajib = '' (skema menolak dengan pesan "wajib"), opsional = null,
 * PIN kosong saat ubah = null (PIN lama tetap). Angka boleh pakai koma desimal.
 */
export function toBody(
  fields: FieldDef[],
  values: FormValues,
  isActive: boolean,
  mode: 'create' | 'edit',
): Record<string, unknown> {
  const body: Record<string, unknown> = { isActive }
  for (const f of fields) {
    if (f.isKey && mode === 'edit') continue
    const raw = (values[f.key] ?? '').trim()
    if (f.type === 'boolean') body[f.key] = raw === 'true'
    else if (f.type === 'number') body[f.key] = raw === '' ? null : Number(raw.replace(',', '.'))
    else if (f.type === 'pin') body[f.key] = raw === '' && mode === 'edit' ? null : raw
    else if (raw === '') body[f.key] = f.required ? (f.type === 'select' ? undefined : '') : null
    else body[f.key] = f.upper ? raw.toUpperCase() : raw
  }
  // versi baris saat form dibuka (Unit, Operator): server menolak 409 kalau sudah diubah admin lain
  if (mode === 'edit' && values.expectUpdatedAt) body.expectUpdatedAt = values.expectUpdatedAt
  return body
}

/** Validasi dengan skema server; error per isian (pesan pertama). */
export function validate(
  schema: z.ZodType,
  body: Record<string, unknown>,
): { input: Record<string, unknown> | null; errors: Record<string, string> } {
  const r = schema.safeParse(body)
  if (r.success) return { input: r.data as Record<string, unknown>, errors: {} }
  const errors: Record<string, string> = {}
  for (const i of r.error.issues) {
    const k = String(i.path[0] ?? '')
    errors[k] ??= i.message
  }
  return { input: null, errors }
}
