import { ACCESS_KEYS, CUSTOM_BASE_ROLES } from '@fms/shared'
import { z } from 'zod'

export const saveAccessSchema = z.object({
  version: z.number().int().nonnegative(),
  roles: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        keys: z.array(z.enum(ACCESS_KEYS)).max(ACCESS_KEYS.length),
        homeKey: z.enum(ACCESS_KEYS),
      }),
    )
    .min(1)
    .max(100),
})
export type SaveAccessInput = z.infer<typeof saveAccessSchema>

const roleFieldsSchema = z.object({
  name: z
    .string()
    .transform((s) => s.replace(/\s+/g, ' ').trim())
    .pipe(z.string().min(1, 'Isi nama role').max(40)),
  baseRole: z.enum(CUSTOM_BASE_ROLES),
})

export const updateRoleSchema = roleFieldsSchema.extend({ version: saveAccessSchema.shape.version })
export type UpdateRoleInput = z.infer<typeof updateRoleSchema>

export const createRoleSchema = roleFieldsSchema.extend({
  keys: z.array(z.enum(ACCESS_KEYS)).max(ACCESS_KEYS.length),
  homeKey: z.enum(ACCESS_KEYS),
})
export type CreateRoleInput = z.infer<typeof createRoleSchema>
