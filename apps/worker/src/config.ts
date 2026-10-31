import { z } from 'zod'

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  TELEMETRY_RETENTION_DAYS: z.coerce.number().int().min(1).max(90).default(3),
  /** simpan jejak telemetri tiap N detik per unit */
  TELEMETRY_SAVE_INTERVAL_S: z.coerce.number().int().min(1).max(60).default(5),
  WORKER_CONSUMER: z.string().default('worker-1'),
  LOG_LEVEL: z.string().default('info'),
})

export type WorkerConfig = z.infer<typeof schema>

export function loadConfig(): WorkerConfig {
  const parsed = schema.safeParse(process.env)
  if (!parsed.success) {
    throw new Error(
      `Konfigurasi worker tidak valid: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
    )
  }
  return parsed.data
}
