import 'server-only'
import { z } from 'zod'

/** Nilai contoh di .env.example: siapa pun yang pernah lihat repo bisa memalsukan cookie dengan ini. */
export const EXAMPLE_SESSION_SECRET = 'ganti-dengan-string-acak-minimal-32-karakter'

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  FMS_SITE: z.string().trim().min(1, 'FMS_SITE wajib diisi'),
  /** Boleh kosong: web memakai nomor dari `core.site`. Kalau diisi harus sama (dicek `requestSite`). */
  FMS_REDIS_DB: z.string().trim().default(''),
  FMS_DB_PASSWORD_CORE: z.string().min(1, 'FMS_DB_PASSWORD_CORE wajib diisi'),
  REDIS_URL: z.string().min(1, 'REDIS_URL wajib diisi'),
  SESSION_SECRET: z
    .string()
    .min(32, 'SESSION_SECRET minimal 32 karakter')
    .refine(
      (s) => s !== EXAMPLE_SESSION_SECRET,
      'SESSION_SECRET masih contoh. Isi hasil: openssl rand -hex 32',
    ),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  TRUST_PROXY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  DEMO_PANEL_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
})

export type ServerEnv = z.infer<typeof schema>

let cached: ServerEnv | null = null

/** Env server tervalidasi. Gagal cepat dengan pesan jelas kalau ada yang kurang. */
export function env(): ServerEnv {
  if (cached) return cached
  const parsed = schema.safeParse(process.env)
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
    throw new Error(`Konfigurasi .env tidak valid. ${detail}`)
  }
  cached = parsed.data
  return cached
}
