import { FLEET_TRUCKS_CEILING, ORDER_KINDS, UNIT_ID_RE } from '@fms/shared'
import { z } from 'zod'
import { siteLat, siteLon } from '../../site-bounds'
import { geofenceIdSchema } from '../geofences/geofences.schema'

export const unitIdSchema = z.string().regex(UNIT_ID_RE, 'Kode unit tidak valid')
export const fleetIdSchema = z.string().regex(/^F\d{1,3}$/, 'Fleet tidak valid')

export const createOrderSchema = z
  .object({
    unitId: unitIdSchema,
    kind: z.enum(ORDER_KINDS),
    fleetId: fleetIdSchema.nullable().optional(),
    reasonCode: z
      .string()
      .regex(/^S\d{2}$/)
      .optional(),
    nodeId: z.string().max(20).optional(),
    lon: siteLon.optional(),
    lat: siteLat.optional(),
    label: z.string().max(80).optional(),
    note: z.string().trim().max(300).optional(),
    routeId: z
      .string()
      .regex(/^R-[A-Z0-9-]+$/)
      .optional(),
    /** Assign next_dump/dump_now: area dumping tujuan */
    dumpGeofenceId: geofenceIdSchema.optional(),
  })
  .refine((o) => !(o.kind === 'next_load' || o.kind === 'load_now') || o.fleetId, {
    message: 'Pilih front loading tujuan',
    path: ['fleetId'],
  })
  .refine((o) => !(o.kind === 'next_dump' || o.kind === 'dump_now') || o.dumpGeofenceId, {
    message: 'Pilih dumping point tujuan',
    path: ['dumpGeofenceId'],
  })
  .refine((o) => o.kind !== 'assign_fleet' || o.fleetId !== undefined, {
    message: 'Pilih fleet tujuan',
    path: ['fleetId'],
  })
  .refine((o) => o.kind !== 'follow_route' || o.routeId, { message: 'Pilih rute', path: ['routeId'] })
  .refine((o) => o.kind !== 'go_to' || o.nodeId || (o.lon !== undefined && o.lat !== undefined), {
    message: 'Pilih titik tujuan',
    path: ['nodeId'],
  })
export type CreateOrderInput = z.infer<typeof createOrderSchema>

/** Pagar isian saja. Batas yang berlaku per site dicek service (`loadFleetLimit`). */
export const truckIdsSchema = z
  .array(unitIdSchema)
  .max(FLEET_TRUCKS_CEILING, 'Satu fleet maksimal 200 hauler.')

export const activateFleetSchema = z.object({
  unitIds: truckIdsSchema.default([]),
})
export const idSchema = z.coerce.number().int().positive()
