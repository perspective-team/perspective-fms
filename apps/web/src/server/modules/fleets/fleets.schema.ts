import { z } from 'zod'
import { fleetIdSchema, unitIdSchema } from '../dispatch/dispatch.schema'
import { geofenceIdSchema } from '../geofences/geofences.schema'

export const fleetDraftSchema = z.object({
  name: z.string().trim().min(3, 'Isi nama fleet minimal 3 huruf.').max(60, 'Nama fleet maksimal 60 huruf.'),
  loaderUnitId: z.string().regex(/^EX-\d{2}$/, 'Alat muat tidak valid'),
  materialCode: z.string().regex(/^[A-Z][A-Z0-9_]{1,9}$/, 'Material tidak valid'),
  dumpGeofenceId: geofenceIdSchema,
  truckIds: z.array(unitIdSchema).max(20).default([]),
  isActive: z.boolean().default(true),
})
export type FleetDraftInput = z.infer<typeof fleetDraftSchema>

export const updateFleetSchema = fleetDraftSchema
  .partial()
  .extend({ confirmRouteChange: z.boolean().default(false) })
  .refine((v) => Object.keys(v).some((k) => k !== 'confirmRouteChange'), 'Tidak ada yang diubah.')
export type UpdateFleetInput = z.infer<typeof updateFleetSchema>

export const previewFleetSchema = fleetDraftSchema
  .omit({ name: true, isActive: true })
  .extend({ fleetId: fleetIdSchema.optional() })
export type PreviewFleetInput = z.input<typeof previewFleetSchema>

export { fleetIdSchema }
