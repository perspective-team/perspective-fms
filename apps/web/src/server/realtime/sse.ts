import 'server-only'

const enc = new TextEncoder()

/** Antrian yang wajar ke satu klien (byte). */
const HIGH_WATER = 64 * 1024
/**
 * Klien yang tertinggal lebih dari ini (tablet sinyal jelek, tab tidur) diputus supaya memori server tidak
 * terus membengkak. EventSource menyambung ulang sendiri dan langsung dapat snapshot terbaru.
 */
export const MAX_BACKLOG = 1024 * 1024

/** Bangun respons SSE. `start` menerima fungsi kirim (dan tutup) lalu mengembalikan fungsi bersih-bersih. */
export function sseResponse(
  req: Request,
  start: (
    send: (data: string) => void,
    comment: (c: string) => void,
    close: () => void,
  ) => Promise<() => void> | (() => void),
): Response {
  let cleanup: (() => void) | null = null
  let heartbeat: NodeJS.Timeout | null = null
  // di luar start(): cancel() saat setup (nunggu Redis/snapshot) juga harus melepas langganan yang dipasang sesudahnya
  let closed = false
  const stream = new ReadableStream<Uint8Array>(
    {
      async start(controller) {
        const write = (s: string) => {
          if (closed) return
          try {
            controller.enqueue(enc.encode(s))
            if ((controller.desiredSize ?? 0) < HIGH_WATER - MAX_BACKLOG) close()
          } catch {
            closed = true
          }
        }
        const close = () => {
          if (closed) return
          closed = true
          if (heartbeat) clearInterval(heartbeat)
          cleanup?.()
          try {
            controller.close()
          } catch {
            // sudah tertutup
          }
        }
        req.signal.addEventListener('abort', close)
        write('retry: 3000\n\n')
        cleanup = await start(
          (data) => write(`data: ${data}\n\n`),
          (c) => write(`: ${c}\n\n`),
          () => close(),
        )
        // klien sudah pergi selama setup: lepas langganan sekarang
        if (closed) {
          cleanup()
          return
        }
        heartbeat = setInterval(() => write(': ping\n\n'), 15_000)
      },
      cancel() {
        if (closed) return
        closed = true
        if (heartbeat) clearInterval(heartbeat)
        cleanup?.()
      },
    },
    new ByteLengthQueuingStrategy({ highWaterMark: HIGH_WATER }),
  )
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}
