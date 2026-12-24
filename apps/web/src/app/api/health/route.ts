import { NextResponse } from 'next/server'
import { core } from '@/server/core-db'
import { coreRedis } from '@/server/redis'

export const dynamic = 'force-dynamic'

async function probe(fn: () => Promise<unknown>): Promise<'ok' | 'down'> {
  try {
    await Promise.race([fn(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 1500))])
    return 'ok'
  } catch {
    return 'down'
  }
}

/** Health check untuk Docker & monitoring: cek DB (lewat core) dan Redis (nomor 0), tanpa konteks site. */
export async function GET() {
  const [database, cache] = await Promise.all([
    probe(() => core()`SELECT 1`),
    probe(() => coreRedis().ping()),
  ])
  const healthy = database === 'ok' && cache === 'ok'
  return NextResponse.json(
    {
      data: { status: healthy ? 'ok' : 'degraded', db: database, redis: cache, ts: new Date().toISOString() },
    },
    { status: healthy ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  )
}
