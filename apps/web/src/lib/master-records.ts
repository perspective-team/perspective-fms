import { HAUL_GROUPS, UNIT_ID_RE } from '@fms/shared'
import { z } from 'zod'

/**
 * Skema Master Data (Unit, Operator, Kode delay, Pesan cepat). Dipakai server (controller) dan dialog
 * di browser, jadi pesan ditulis sendiri (Indonesia, terjemahan di kamus en.ts). Body PATCH = record utuh
 * tanpa kunci, supaya dialog dan tombol Nonaktifkan memakai skema yang sama.
 */

export const OPERATOR_ROLES = ['operator', 'operator_spare', 'supervisor', 'mechanic'] as const
export const DELAY_CATEGORIES = ['standby', 'delay', 'maintenance'] as const
export const QUICK_KINDS = ['operator_to_dispatcher', 'dispatcher_to_operator', 'broadcast'] as const

export const MASTER_MSG = {
  required: 'Wajib diisi.',
  number: 'Isi angka.',
  unitId:
    'Format kode unit seperti DT-110 atau ADT 108: huruf besar dan angka, dipisah tanda hubung atau spasi.',
  operatorId:
    'Format ID seperti OPR-1050 atau OPR-W0001: 3 huruf, tanda hubung, boleh 1 huruf, lalu 2 sampai 4 angka.',
  delayCode: 'Format kode seperti S14: 1 huruf lalu 2 angka.',
  quickCode: 'Format kode seperti Q10 atau BC07: 1 sampai 3 huruf lalu 2 sampai 3 angka.',
  model: 'Pilih model.',
  year: 'Tahun antara 1990 dan 2100.',
  hm: 'HM antara 0 dan 999.999.',
  name: 'Nama minimal 2 huruf.',
  tooLong: 'Terlalu panjang.',
  crew: 'Pilih crew.',
  role: 'Pilih peran.',
  date: 'Tanggal tidak valid.',
  simperExpiry: 'Isi tanggal berlaku SIMPER.',
  pin: 'PIN 4 sampai 6 angka.',
  category: 'Pilih kategori.',
  kind: 'Pilih arah pesan.',
  text: 'Isi pesan minimal 2 huruf.',
  sort: 'Urutan 0 sampai 999.',
  nik: 'NIK 4 sampai 30 karakter: huruf, angka, atau tanda hubung. Contoh BKA-192803.',
} as const

const optText = (max: number) => z.string().trim().max(max, MASTER_MSG.tooLong).nullable()
/** NIK (Nomor Induk Karyawan) = kolom `employee_no`, unik. Kosong = null. */
const nik = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{4,30}$/, MASTER_MSG.nik)
  .nullable()
const num = () => z.number({ error: MASTER_MSG.number })

// ---------------------------------------------------------------- unit ---
const unitFields = {
  modelId: z.string({ error: MASTER_MSG.model }).min(1, MASTER_MSG.model),
  year: num().int(MASTER_MSG.year).min(1990, MASTER_MSG.year).max(2100, MASTER_MSG.year).nullable(),
  hmStart: num().min(0, MASTER_MSG.hm).max(999_999, MASTER_MSG.hm),
  /** kelompok hauling (laporan internal/eksternal); tidak dikirim = tetap */
  haulGroup: z.enum(HAUL_GROUPS).nullable().optional(),
  gpsImei: optText(40),
  fuelFlowMeter: optText(40),
  dashcam: optText(40),
  tablet: optText(40),
  isActive: z.boolean(),
}
/** `updatedAt` saat form dibuka: beda dengan di DB = 409 (perubahan admin lain tidak tertimpa diam-diam). */
const expectUpdatedAt = z.iso.datetime({ offset: true }).optional()
export const unitUpdateSchema = z.object({ ...unitFields, expectUpdatedAt })
export const unitCreateSchema = z.object({
  id: z.string().trim().toUpperCase().regex(UNIT_ID_RE, MASTER_MSG.unitId),
  ...unitFields,
})
export type UnitCreateInput = z.infer<typeof unitCreateSchema>
export type UnitUpdateInput = z.infer<typeof unitUpdateSchema>

// ------------------------------------------------------------ operator ---
const operatorFields = {
  name: z.string().trim().min(2, MASTER_MSG.name).max(80, MASTER_MSG.tooLong),
  employeeNo: nik,
  crew: z.enum(['A', 'B'], { error: MASTER_MSG.crew }),
  role: z.enum(OPERATOR_ROLES, { error: MASTER_MSG.role }),
  title: optText(60),
  simperNumber: optText(40),
  /** izin alat dipisah koma, contoh "HD785, PC2000" */
  simperPermits: optText(160),
  simperExpiry: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, MASTER_MSG.date)
    .nullable(),
  isActive: z.boolean(),
}
const simperComplete = (o: { simperNumber: string | null; simperExpiry: string | null }) =>
  !o.simperNumber || !!o.simperExpiry
const pin = z.string().regex(/^\d{4,6}$/, MASTER_MSG.pin)
export const operatorCreateSchema = z
  .object({
    id: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}-[A-Z]?\d{2,4}$/, MASTER_MSG.operatorId),
    ...operatorFields,
    pin,
  })
  .refine(simperComplete, { path: ['simperExpiry'], message: MASTER_MSG.simperExpiry })
/** `pin` null = PIN lama tetap. */
export const operatorUpdateSchema = z
  .object({ ...operatorFields, pin: pin.nullable(), expectUpdatedAt })
  .refine(simperComplete, { path: ['simperExpiry'], message: MASTER_MSG.simperExpiry })
export type OperatorCreateInput = z.infer<typeof operatorCreateSchema>
export type OperatorUpdateInput = z.infer<typeof operatorUpdateSchema>
/** Menu Operator: ubah nama dan NIK saja (data lain tetap lewat Master Data). */
export const operatorProfileSchema = z.object({ name: operatorFields.name, employeeNo: nik })
export type OperatorProfileInput = z.infer<typeof operatorProfileSchema>

/** Foto operator: browser mengecilkan dulu jadi JPEG persegi, server cuma cek jenis dan ukuran. */
export const PHOTO_MIMES = ['image/jpeg', 'image/png', 'image/webp'] as const
export const PHOTO_MAX_BYTES = 200 * 1024
export const PHOTO_SIZE_PX = 256

/** Pesan error foto (null = boleh). Sama di browser dan server. */
export function photoProblem(mime: string, bytes: number): string | null {
  if (!(PHOTO_MIMES as readonly string[]).includes(mime)) return 'Foto harus JPG, PNG, atau WebP.'
  if (bytes <= 0) return 'File foto kosong. Pilih foto lain.'
  if (bytes > PHOTO_MAX_BYTES) return 'Foto lebih dari 200 KB. Pilih foto lain atau potong dulu.'
  return null
}

// ---------------------------------------------------------- kode delay ---
const delayFields = {
  category: z.enum(DELAY_CATEGORIES, { error: MASTER_MSG.category }),
  name: z.string().trim().min(2, MASTER_MSG.name).max(60, MASTER_MSG.tooLong),
  /** tampil paling atas di lembar Laporan Event tablet */
  pinned: z.boolean().default(false),
  isActive: z.boolean(),
}
export const delayCodeUpdateSchema = z.object(delayFields)
export const delayCodeCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]\d{2}$/, MASTER_MSG.delayCode),
  ...delayFields,
})
export type DelayCodeCreateInput = z.infer<typeof delayCodeCreateSchema>
export type DelayCodeUpdateInput = z.infer<typeof delayCodeUpdateSchema>

// --------------------------------------------------------- pesan cepat ---
const quickFields = {
  kind: z.enum(QUICK_KINDS, { error: MASTER_MSG.kind }),
  text: z.string().trim().min(2, MASTER_MSG.text).max(160, MASTER_MSG.tooLong),
  sort: num().int(MASTER_MSG.sort).min(0, MASTER_MSG.sort).max(999, MASTER_MSG.sort),
  isActive: z.boolean(),
}
export const quickMessageUpdateSchema = z.object(quickFields)
export const quickMessageCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{1,3}\d{2,3}$/, MASTER_MSG.quickCode),
  ...quickFields,
})
export type QuickMessageCreateInput = z.infer<typeof quickMessageCreateSchema>
export type QuickMessageUpdateInput = z.infer<typeof quickMessageUpdateSchema>

/** Kunci di URL (`/api/master/<jenis>/:id`): huruf, angka, tanda hubung, spasi tunggal (unit WBN `ADT 108`). */
export const masterKeyParam = z
  .string()
  .regex(/^[A-Za-z0-9-]+(?: [A-Za-z0-9-]+){0,3}$/)
  .min(2)
  .max(20)
