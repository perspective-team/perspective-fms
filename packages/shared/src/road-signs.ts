/** Jenis rambu jalan tambang (Site Editor S5, kolom `road_point.sign_type`). */
export const SIGN_TYPES = [
  'speed_limit',
  'uphill',
  'downhill',
  'sharp_curve',
  'intersection',
  'stop',
  'equipment_area',
  'dust',
  'no_overtaking',
  'text',
] as const
export type SignType = (typeof SIGN_TYPES)[number]
