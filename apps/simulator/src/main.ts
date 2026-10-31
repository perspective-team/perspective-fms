/**
 * @fms/simulator: kerangka proses. Logika lengkap dibuat di Fase 1 (lihat docs/04-architecture.md).
 */
import { loadRootEnv } from '@fms/shared/config'
import { createRedis } from '@fms/shared/redis'
import { installShutdown } from '@fms/shared/runtime'
import pino from 'pino'

loadRootEnv()
const log = pino({ name: 'simulator', level: process.env.LOG_LEVEL ?? 'info' })
const redis = createRedis('simulator')
installShutdown(log, [{ name: 'redis', close: () => redis.quit() }])

redis.on('ready', () => log.info({}, 'simulator siap, menunggu implementasi Fase 1'))
redis.on('error', (err) => log.error({ err: err.message }, 'redis error'))
