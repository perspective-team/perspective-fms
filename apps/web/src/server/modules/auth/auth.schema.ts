import { z } from 'zod'

export const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username wajib diisi').max(64),
  password: z.string().min(1, 'Password wajib diisi').max(128),
  /** halaman yang diminta sebelum login, dinilai `safeNextPath` */
  next: z.string().max(300).optional(),
})
export type LoginInput = z.infer<typeof loginSchema>
