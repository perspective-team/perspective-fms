import { USERNAME_RE } from '@fms/domain'
import { GLOBAL_ROLES } from '@fms/shared'
import { z } from 'zod'

const roleId = z.string().min(1).max(64)

export const createUserSchema = z
  .object({
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(USERNAME_RE, 'Username harus 3 sampai 32 huruf kecil, angka, titik, garis bawah, atau strip'),
    fullName: z.string().trim().min(1, 'Nama wajib diisi').max(80),
    title: z
      .string()
      .trim()
      .max(80)
      .nullish()
      .transform((s) => s || null),
    globalRole: z
      .enum(GLOBAL_ROLES)
      .nullish()
      .transform((r) => r ?? null),
    grants: z.array(z.object({ siteId: z.string().min(1).max(64), roleId })).max(100),
  })
  .refine((u) => u.globalRole || u.grants.length > 0, 'Pilih minimal satu site, atau role semua site')
  .refine(
    (u) => !u.globalRole || u.grants.length === 0,
    'Akun dengan role semua site tidak butuh akses per site',
  )
  .refine(
    (u) => new Set(u.grants.map((g) => g.siteId)).size === u.grants.length,
    'Satu site hanya boleh dipilih sekali',
  )
export type CreateUserInput = z.infer<typeof createUserSchema>

/** Yang tidak dikirim tetap seperti barisnya sekarang (`setGrant`). */
export const grantSchema = z
  .object({ roleId, isActive: z.boolean() })
  .partial()
  .refine((g) => g.roleId !== undefined || g.isActive !== undefined, 'Isi role atau status akses')
export type GrantInput = z.infer<typeof grantSchema>

export const statusSchema = z.object({ isActive: z.boolean() })
export const globalRoleSchema = z.object({ globalRole: z.enum(GLOBAL_ROLES).nullable() })
