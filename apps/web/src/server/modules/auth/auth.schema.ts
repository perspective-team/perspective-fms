import { z } from 'zod'

export const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username wajib diisi').max(64),
  password: z.string().min(1, 'Password wajib diisi').max(128),
  /** halaman yang diminta sebelum login, dinilai `safeNextPath` */
  next: z.string().max(300).optional(),
})
/** Aturan password baru dicek di service (`passwordProblem`), supaya pesannya jelas. */
export const passwordSchema = z.object({
  currentPassword: z.string().min(1, 'Password wajib diisi').max(128),
  newPassword: z.string(),
})
export type PasswordInput = z.infer<typeof passwordSchema>

export type LoginInput = z.infer<typeof loginSchema>
