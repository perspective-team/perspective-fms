import { z } from 'zod'

const bool = (def: 'true' | 'false') =>
  z
    .enum(['true', 'false'])
    .default(def)
    .transform((v) => v === 'true')

const schema = z.object({
  REDIS_URL: z.string().min(1),
  /** kosong = fleet dari file seed (simulator cuma membaca database, lewat koneksi read-only) */
  DATABASE_URL: z
    .string()
    .optional()
    .transform((v) => (v ? v : undefined)),
  SIM_ENABLED: bool('true'),
  SIM_SPEED: z.coerce.number().min(0.25).max(60).default(1),
  /** kosong = mulai dari jam sekarang (WITA) */
  SIM_START_TIME: z
    .string()
    .optional()
    .transform((v) => (v ? v : undefined))
    .pipe(z.iso.datetime({ offset: true }).optional()),
  SIM_SEED: z.coerce.number().int().default(42),
  SIM_RANDOM_EVENTS: bool('true'),
  SIM_RANDOM_WEATHER: bool('false'),
  SIM_EMIT_INTERVAL_S: z.coerce.number().int().min(1).max(10).default(2),
  LOG_LEVEL: z.string().default('info'),
})

export type SimConfig = z.infer<typeof schema>

export function loadConfig(): SimConfig {
  const parsed = schema.safeParse(process.env)
  if (!parsed.success) {
    throw new Error(
      `Konfigurasi simulator tidak valid: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
    )
  }
  return parsed.data
}
