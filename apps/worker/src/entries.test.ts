import { STREAM_DATA_FIELD, STREAMS } from '@fms/shared'
import { describe, expect, it } from 'vitest'
import { parseEntries } from './entries'

describe('parseEntries', () => {
  it('entri tertunda yang dipangkas MAXLEN (fields null) jadi rusak, bukan TypeError', () => {
    const ok = JSON.stringify({ type: 'demo_reset', ts: '2026-11-07T02:00:00.000Z', actor: 'dispatcher' })
    const r = parseEntries([
      [STREAMS.telemetryRaw, [['1-0', null]]],
      [
        STREAMS.ops,
        [
          ['2-0', [STREAM_DATA_FIELD, ok]],
          ['3-0', null],
        ],
      ],
    ])
    expect(r.bad).toEqual([
      { stream: STREAMS.telemetryRaw, id: '1-0' },
      { stream: STREAMS.ops, id: '3-0' },
    ])
    expect(r.entries.map((e) => e.id)).toEqual(['2-0'])
  })
})
