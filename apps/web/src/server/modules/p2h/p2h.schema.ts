import { z } from 'zod'

const id = z.coerce.number().int().positive()
export const p2hIdSchema = id
/** tanpa `date` = antrean yang menunggu, dengan `date` = semua kiriman tanggal produksi itu */
export const p2hListSchema = z.object({
  date: z.iso.date({ message: 'Tanggal tidak valid. Pilih tanggal dari kalender.' }).optional(),
})
export const p2hApproveSchema = z.object({ ids: z.array(z.number().int().positive()).min(1).max(1000) })
export const p2hRejectSchema = z.object({
  reason: z.string().trim().min(3, 'Tulis alasan penolakan dulu.').max(200),
})
/** 128 bit acak, base64url */
export const P2H_TOKEN_RE = /^[A-Za-z0-9_-]{22}$/
