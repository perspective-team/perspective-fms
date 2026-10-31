import { z } from 'zod'
import { fleetIdSchema, unitIdSchema } from '../dispatch/dispatch.schema'

export const routeIdSchema = z.string().regex(/^R-[A-Z0-9-]+$/, 'ID rute tidak valid')
const nodeId = z.string().regex(/^[A-Z0-9_]{2,12}$/, 'Titik tidak valid')

export const routeStopsSchema = z
  .object({
    from: nodeId,
    to: nodeId,
    via: z.array(nodeId).max(8, 'Maksimal 8 waypoint').default([]),
  })
  .refine((o) => o.from !== o.to || o.via.length > 0, {
    message: 'Asal dan tujuan sama. Pilih tujuan lain atau tambah waypoint',
    path: ['to'],
  })
export type RouteStops = z.infer<typeof routeStopsSchema>

export const createRouteSchema = z.object({
  name: z.string().trim().min(3, 'Nama minimal 3 huruf').max(80),
  stops: routeStopsSchema,
})

export const sendRouteSchema = z
  .object({
    unitIds: z.array(unitIdSchema).max(40).default([]),
    fleetId: fleetIdSchema.optional(),
    note: z.string().trim().max(300).optional(),
  })
  .refine((o) => o.unitIds.length > 0 || o.fleetId, {
    message: 'Pilih unit atau fleet tujuan',
    path: ['unitIds'],
  })
