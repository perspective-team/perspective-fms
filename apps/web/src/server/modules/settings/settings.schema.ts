import { ruleOverridesSchema, targetOverridesSchema } from '@fms/shared'
import { z } from 'zod'

export const saveSettingsSchema = z.object({
  rules: ruleOverridesSchema,
  targets: targetOverridesSchema,
})
export type SaveSettingsInput = z.infer<typeof saveSettingsSchema>

export const quickLoginSchema = z.object({ enabled: z.boolean() })
