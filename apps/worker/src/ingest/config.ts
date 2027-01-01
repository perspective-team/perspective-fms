import { z } from 'zod'

const schema = z
  .object({
    MCEASY_WEBHOOK_SECRET: z.string().trim().default(''),
    /** kosong = enforce. `log` = signature cuma dicatat, request tetap diterima */
    MCEASY_SIGNATURE_MODE: z.enum(['', 'enforce', 'log']).default(''),
    /** bagian rahasia di ujung alamat webhook */
    MCEASY_WEBHOOK_TOKEN: z
      .string()
      .trim()
      .regex(/^([A-Za-z0-9_-]{32,})?$/, 'minimal 32 huruf atau angka, buat dengan openssl rand -hex 32')
      .default(''),
    INGEST_PORT: z.string().default(''),
  })
  .refine((c) => c.MCEASY_SIGNATURE_MODE === 'log' || c.MCEASY_WEBHOOK_SECRET, {
    path: ['MCEASY_WEBHOOK_SECRET'],
    message: 'belum diisi (sama dengan webhook secret di McEasy)',
  })
  // tanpa signature dan tanpa token, siapa pun yang tahu alamatnya bisa memasukkan posisi palsu
  .refine((c) => c.MCEASY_SIGNATURE_MODE !== 'log' || c.MCEASY_WEBHOOK_TOKEN, {
    path: ['MCEASY_WEBHOOK_TOKEN'],
    message: 'wajib diisi selama MCEASY_SIGNATURE_MODE=log',
  })

export type IngestConfig = { secret: string; enforce: boolean; token: string; port: number }

export function ingestConfig(env: NodeJS.ProcessEnv = process.env): IngestConfig {
  const p = schema.safeParse(env)
  if (!p.success)
    throw new Error(
      `Setelan GPS McEasy di .env tidak sah: ${p.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
    )
  return {
    secret: p.data.MCEASY_WEBHOOK_SECRET,
    enforce: p.data.MCEASY_SIGNATURE_MODE !== 'log',
    token: p.data.MCEASY_WEBHOOK_TOKEN,
    port: Number(p.data.INGEST_PORT || 3210),
  }
}
