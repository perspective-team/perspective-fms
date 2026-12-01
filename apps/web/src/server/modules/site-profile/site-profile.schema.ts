import { siteProfileIdSchema } from '@fms/shared'
import { z } from 'zod'

export const switchSiteProfileSchema = z.object({ profile: siteProfileIdSchema })
export type SwitchSiteProfileInput = z.infer<typeof switchSiteProfileSchema>
