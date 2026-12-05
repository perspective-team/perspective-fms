import { describe, expect, it } from 'vitest'
import { CONSUMER_GROUPS, STREAM_MAXLEN, STREAMS } from './channels'
import { mapconvJobSchema } from './site-map'

describe('mapconv', () => {
  it('nama stream dan group', () => {
    expect(STREAMS.mapconvJobs).toBe('mapconv:jobs')
    expect(CONSUMER_GROUPS.mapconv).toBe('mapconv')
    expect(STREAM_MAXLEN.mapconvJobs).toBe(1000)
  })
  it('skema job', () => {
    expect(mapconvJobSchema.safeParse({ basemapId: 'BM-0001' }).success).toBe(true)
    expect(mapconvJobSchema.safeParse({ basemapId: 'BM-123' }).success).toBe(false)
    expect(mapconvJobSchema.safeParse({ basemapId: '../etc' }).success).toBe(false)
  })
})
