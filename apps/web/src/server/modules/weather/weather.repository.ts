import 'server-only'
import { rainTime, weatherSpans } from '@fms/db'
import { db } from '../../db'

/** Catatan cuaca yang menyentuh [from, to) plus catatan yang masih berjalan, urut waktu. */
export const spans = (from: Date, to: Date) => weatherSpans(db(), from, to)

/** Jam hujan di [from, to) + detik standby per unit di jam hujan (S_hujan). */
export const rain = (from: Date, to: Date, unitId?: string) => rainTime(db(), from, to, unitId)
