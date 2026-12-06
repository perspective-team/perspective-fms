import { z } from 'zod'

/** Telemetri mentah dari alat (atau simulator). Format v1, lihat docs/04-architecture.md bagian 4.1. */
export const telemetryV1Schema = z.object({
  v: z.literal(1),
  source: z.enum(['sim', 'gps', 'mdvr', 'can']),
  deviceId: z.string().min(1),
  unitId: z.string().min(1),
  ts: z.iso.datetime({ offset: true }),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  speedKmh: z.number().min(0).max(250),
  headingDeg: z.number().min(0).max(360),
  gpsFix: z.enum(['ok', 'weak', 'none']),
  ignition: z.boolean(),
  fuelInLph: z.number().min(0).optional(),
  fuelOutLph: z.number().min(0).optional(),
  fuelTotalL: z.number().min(0).optional(),
  /** sensor level tangki (fuel sender), liter mentah: masih bergoyang, worker yang menghaluskan */
  fuelLevelL: z.number().min(0).optional(),
  payload: z.number().min(0).optional(),
  hm: z.number().min(0).optional(),
  /** event AI dashcam (DMS) di sampel ini: mata menutup (`drowsy`) atau tanda lelah, mis. sering menguap (`fatigue`) */
  dms: z.enum(['drowsy', 'fatigue']).optional(),
})

export type TelemetryV1 = z.infer<typeof telemetryV1Schema>

/** Field Redis stream: satu field `d` berisi JSON, supaya parsing seragam. */
export const STREAM_DATA_FIELD = 'd'
