import { displaySettingsSchema, ruleOverridesSchema, targetOverridesSchema } from '@fms/shared'
import { z } from 'zod'

export const saveSettingsSchema = z.object({
  rules: ruleOverridesSchema,
  targets: targetOverridesSchema,
  display: displaySettingsSchema.optional(),
})
export type SaveSettingsInput = z.infer<typeof saveSettingsSchema>
