import { ACCESS_KEYS, ROLES } from '@fms/shared'
import { z } from 'zod'

export const saveAccessSchema = z.object({
  version: z.number().int().nonnegative(),
  roles: z
    .array(
      z.object({
        id: z.enum(ROLES),
        keys: z.array(z.enum(ACCESS_KEYS)).max(ACCESS_KEYS.length),
        homeKey: z.enum(ACCESS_KEYS),
      }),
    )
    .min(1)
    .max(ROLES.length),
})
export type SaveAccessInput = z.infer<typeof saveAccessSchema>
