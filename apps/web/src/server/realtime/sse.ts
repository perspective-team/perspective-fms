import 'server-only'

const enc = new TextEncoder()

/** Bangun respons SSE. `start` menerima fungsi kirim dan mengembalikan fungsi bersih-bersih. */
export function sseResponse(
  req: Request,
  start: (send: (data: string) => void, comment: (c: string) => void) => Promise<() => void> | (() => void),
): Response {
  let cleanup: (() => void) | null = null
  let heartbeat: NodeJS.Timeout | null = null
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false
      const write = (s: string) => {
        if (closed) return
        try {
          controller.enqueue(enc.encode(s))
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
      )
      heartbeat = setInterval(() => write(': ping\n\n'), 15_000)
    },
    cancel() {
      if (heartbeat) clearInterval(heartbeat)
      cleanup?.()
    },
  })
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}
