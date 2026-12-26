import { HAUL_GROUPS } from '@fms/shared'
import { z } from 'zod'
import { fleetIdSchema, unitIdSchema } from '../dispatch/dispatch.schema'
import { geofenceIdSchema } from '../geofences/geofences.schema'

const truckIdsSchema = z.array(unitIdSchema).max(60, 'Satu fleet maksimal 60 hauler.')

export const fleetDraftSchema = z.object({
  name: z.string().trim().min(3, 'Isi nama fleet minimal 3 huruf.').max(60, 'Nama fleet maksimal 60 huruf.'),
  loadGeofenceId: geofenceIdSchema,
  materialCode: z.string().regex(/^[A-Z][A-Z0-9_]{1,9}$/, 'Material tidak valid'),
  dumpGeofenceId: geofenceIdSchema,
  truckIds: truckIdsSchema.default([]),
  isActive: z.boolean().default(true),
  haulGroup: z.enum(HAUL_GROUPS).nullable().optional(),
})
export type FleetDraftInput = z.infer<typeof fleetDraftSchema>

export const updateFleetSchema = fleetDraftSchema
  .partial()
  // tanpa nilai bawaan: `.partial()` tetap mengisi default, jadi truk lepas semua saat cuma ganti nama
  .extend({
    truckIds: truckIdsSchema.optional(),
    isActive: z.boolean().optional(),
    confirmRouteChange: z.boolean().default(false),
  })
  .refine((v) => Object.keys(v).some((k) => k !== 'confirmRouteChange'), 'Tidak ada yang diubah.')
export type UpdateFleetInput = z.infer<typeof updateFleetSchema>

export const previewFleetSchema = fleetDraftSchema
  .omit({ name: true, isActive: true, haulGroup: true })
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
