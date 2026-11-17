/** Parsing hasil XREADGROUP jadi entri telemetri/ops yang valid + daftar entri rusak (tetap di-ACK). */
import {
  type OpsEvent,
  opsEventSchema,
  STREAM_DATA_FIELD,
  STREAMS,
  type TelemetryV1,
  telemetryV1Schema,
} from '@fms/shared'

export type Entry =
  | { stream: string; id: string; ts: number; kind: 'tlm'; data: TelemetryV1 }
  | { stream: string; id: string; ts: number; kind: 'ops'; data: OpsEvent }

export type StreamReply = [string, [string, string[] | null][]][] | null

export function parseEntries(res: StreamReply): {
  entries: Entry[]
  bad: { stream: string; id: string }[]
} {
  const entries: Entry[] = []
  const bad: { stream: string; id: string }[] = []
  for (const [stream, msgs] of res ?? []) {
    for (const [id, fields] of msgs) {
      try {
        // entri tertunda yang sudah dipangkas MAXLEN datang tanpa isi (null): dicatat rusak lalu di-ACK
        const raw = fields ? fields[fields.indexOf(STREAM_DATA_FIELD) + 1] : undefined
        const json = JSON.parse(raw ?? 'null')
        if (stream === STREAMS.telemetryRaw) {
          const p = telemetryV1Schema.safeParse(json)
          if (p.success) entries.push({ stream, id, ts: Date.parse(p.data.ts), kind: 'tlm', data: p.data })
          else bad.push({ stream, id })
        } else {
          const p = opsEventSchema.safeParse(json)
          if (p.success) entries.push({ stream, id, ts: Date.parse(p.data.ts), kind: 'ops', data: p.data })
          else bad.push({ stream, id })
        }
      } catch {
        bad.push({ stream, id })
      }
    }
  }
  // urut waktu; event ops lebih dulu kalau waktunya sama (status operator berlaku sebelum sampel)
  entries.sort((a, b) => a.ts - b.ts || (a.kind === b.kind ? 0 : a.kind === 'ops' ? -1 : 1))
  return { entries, bad }
}
