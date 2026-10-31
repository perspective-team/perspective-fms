/**
 * Siklus hidup proses Node (worker, simulator): shutdown rapi saat SIGINT/SIGTERM,
 * supaya data tidak setengah tertulis dan koneksi ditutup bersih.
 */
type Closer = { name: string; close: () => Promise<unknown> | unknown }
type Log = { info: (obj: object, msg: string) => void; error: (obj: object, msg: string) => void }

export function installShutdown(
  log: Log,
  closers: Closer[],
  timeoutMs = 10_000,
): { shuttingDown: () => boolean } {
  let down = false
  const run = async (signal: string) => {
    if (down) return
    down = true
    log.info({ signal }, 'shutdown dimulai')
    const timer = setTimeout(() => {
      log.error({ timeoutMs }, 'shutdown melewati batas waktu, keluar paksa')
      process.exit(1)
    }, timeoutMs)
    timer.unref()
    // tutup dari yang terakhir didaftarkan (kebalikan urutan buka)
    for (const c of [...closers].reverse()) {
      try {
        await c.close()
      } catch (err) {
        log.error({ err, closer: c.name }, 'gagal menutup')
      }
    }
    log.info({}, 'shutdown selesai')
    process.exit(0)
  }
  process.on('SIGINT', () => void run('SIGINT'))
  process.on('SIGTERM', () => void run('SIGTERM'))
  process.on('unhandledRejection', (err) => log.error({ err }, 'unhandled rejection'))
  return { shuttingDown: () => down }
}
