/**
 * Penerima webhook McEasy. Titik ditahan sebentar lalu dikirim urut waktu, karena McEasy mengirim beberapa titik
 * sekaligus tanpa urutan dan worker membuang titik yang lebih tua dari titik terakhir unit itu.
 */
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { TelemetryV1 } from '@fms/shared'
import { type GpsPoint, parseLocation, verifySignature } from './mceasy'
import { findUnit, type UnitIndex, type UnitRef } from './units'

export const WEBHOOK_PATH = '/webhooks/mceasy'
const MAX_BODY_BYTES = 1024 * 1024
/** Redis mati: titik ditahan di memori sampai sebanyak ini, sesudahnya McEasy dijawab 503. */
const MAX_BUFFER = 50_000

type Log = { info: (o: object, m: string) => void; warn: (o: object, m: string) => void }

export type IngestDeps = {
  secret: string
  /** false = signature salah atau tidak ada cuma dicatat */
  enforce: boolean
  index: () => UnitIndex
  /** tulis titik satu site ke `tlm:raw`, sudah urut waktu */
  write: (redisDb: number, points: TelemetryV1[]) => Promise<void>
  log: Log
}

export class Ingest {
  private buffer: { ref: UnitRef; data: TelemetryV1 }[] = []
  private flushing: Promise<void> | null = null
  /** sekali per alat dan sebab, supaya log tidak penuh */
  private readonly warned = new Set<string>()
  private signatureSeen = false

  constructor(private readonly deps: IngestDeps) {}

  /** Return status HTTP. */
  receive(headers: IncomingMessage['headers'], rawBody: string): number {
    const { secret, enforce, log } = this.deps
    if (verifySignature(headers, rawBody, secret)) {
      if (!this.signatureSeen) log.info({ enforce }, 'signature McEasy cocok')
      this.signatureSeen = true
    } else {
      const signature = headers['x-mceasywebhook-signature'] ? 'salah' : 'tidak ada'
      this.warnOnce(
        `signature:${signature}`,
        { signature },
        `signature McEasy tidak cocok, request ${enforce ? 'ditolak' : 'tetap diterima (MCEASY_SIGNATURE_MODE=log)'}`,
      )
      if (enforce) return 401
    }
    const p = parseLocation(rawBody)
    if (p === 'ignored') return 200
    if (p === 'invalid') {
      this.warnOnce(
        'invalid',
        { rawBody: rawBody.slice(0, 1000) },
        'event lokasi McEasy tidak lengkap, dilewati',
      )
      return 200
    }
    return this.add(p)
  }

  private add(p: GpsPoint): number {
    const ref = findUnit(this.deps.index(), p)
    if (typeof ref === 'string') {
      const why =
        ref === 'unknown'
          ? 'GPS belum terdaftar: isi GPS IMEI unit di Master Data'
          : 'GPS IMEI atau kode unit ini dipakai lebih dari satu unit: betulkan di Master Data'
      this.warnOnce(`${ref}:${p.imei}`, { imei: p.imei, codes: p.codes }, why)
      return 200
    }
    if (this.buffer.length >= MAX_BUFFER) return 503
    this.warned.delete(`unknown:${p.imei}`)
    this.warned.delete(`ambiguous:${p.imei}`)
    this.buffer.push({ ref, data: { ...p.data, unitId: ref.unitId } })
    return 200
  }

  private warnOnce(key: string, obj: object, msg: string) {
    if (this.warned.has(key)) return
    if (this.warned.size >= 10_000) this.warned.clear()
    this.warned.add(key)
    this.deps.log.warn(obj, msg)
  }

  /** Kirim isi buffer. Site yang gagal ditulis dikembalikan ke buffer dan dicoba lagi di putaran berikutnya. */
  flush(): Promise<void> {
    this.flushing ??= this.write().finally(() => {
      this.flushing = null
    })
    return this.flushing
  }

  private async write() {
    const batch = this.buffer
    this.buffer = []
    batch.sort((a, b) => (a.data.ts < b.data.ts ? -1 : a.data.ts > b.data.ts ? 1 : 0))
    for (const redisDb of new Set(batch.map((b) => b.ref.redisDb))) {
      const items = batch.filter((b) => b.ref.redisDb === redisDb)
      try {
        await this.deps.write(
          redisDb,
          items.map((i) => i.data),
        )
      } catch (err) {
        this.buffer.push(...items)
        this.deps.log.warn({ err, redisDb, points: items.length }, 'gagal menulis ke Redis, dicoba lagi')
      }
    }
  }

  get pending() {
    return this.buffer.length
  }
}

/** `token` diisi: alamat webhook jadi `/webhooks/mceasy/<token>`, alamat tanpa token dijawab 404. */
export function createIngestServer(ingest: Ingest, token = ''): Server {
  const webhook = token ? `${WEBHOOK_PATH}/${token}` : WEBHOOK_PATH
  return createServer((req, res) => {
    const reply = (status: number) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: status < 400 }))
    }
    const path = (req.url ?? '').split('?')[0]
    if (req.method === 'GET' && path === '/health') return reply(200)
    if (path !== webhook) return reply(404)
    // McEasy bisa mengecek alamat dengan GET sebelum mengirim event
    if (req.method === 'GET' || req.method === 'HEAD') return reply(200)
    if (req.method !== 'POST') return reply(405)
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size <= MAX_BODY_BYTES) chunks.push(c)
      else if (!res.headersSent) {
        res.setHeader('connection', 'close')
        reply(413)
      }
    })
    req.on('end', () => {
      if (res.headersSent) return
      let status = 400
      // isi kiriman belum tentu dari McEasy: error di sini tidak boleh mematikan proses (JSON bersarang dalam, misalnya)
      try {
        status = ingest.receive(req.headers, Buffer.concat(chunks).toString('utf8'))
      } catch {}
      reply(status)
    })
  })
}
