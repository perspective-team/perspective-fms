import { z } from 'zod'
import { FLEET_LIMIT_MESSAGE, MAX_FLEET_TRUCKS } from '@/lib/fleet-limit'
import { fleetIdSchema, unitIdSchema } from '../dispatch/dispatch.schema'
import { geofenceIdSchema } from '../geofences/geofences.schema'

export const fleetDraftSchema = z.object({
  name: z.string().trim().min(3, 'Isi nama fleet minimal 3 huruf.').max(60, 'Nama fleet maksimal 60 huruf.'),
  loadGeofenceId: geofenceIdSchema,
  materialCode: z.string().regex(/^[A-Z][A-Z0-9_]{1,9}$/, 'Material tidak valid'),
  dumpGeofenceId: geofenceIdSchema,
  truckIds: z.array(unitIdSchema).max(MAX_FLEET_TRUCKS, FLEET_LIMIT_MESSAGE).default([]),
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

/** Import Excel: baris pratinjau berstatus baru dikirim balik, `n` = nomor baris di Excel (pesan error). */
export const importFleetsSchema = z.object({
  items: z
    .array(fleetDraftSchema.extend({ n: z.number().int().min(1).max(10_000) }))
    .min(1, 'Tidak ada fleet untuk diimport.')
    .max(50, 'Maksimal 50 fleet sekali import.'),
})
export type ImportFleetItem = z.infer<typeof importFleetsSchema>['items'][number]

export { fleetIdSchema }
