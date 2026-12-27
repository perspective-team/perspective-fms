import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api, shouldRetry } from './api'

afterEach(() => vi.unstubAllGlobals())

describe('api', () => {
  it('memanggil API site di alamat tab, API global tanpa awalan', async () => {
    const fetchMock = vi.fn(async (_url: string) => Response.json({ data: 1 }))
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('window', { location: { pathname: '/mbma/live' } })
    await api('/api/units')
    await api('/api/auth/logout')
    vi.stubGlobal('window', { location: { pathname: '/live' } })
    await api('/api/units')
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/mbma/api/units',
      '/api/auth/logout',
      '/api/units',
    ])
  })
})

describe('shouldRetry', () => {
  it('putus jaringan (status 0) dan 5xx dicoba lagi sampai 2x', () => {
    for (const status of [0, 500, 503]) {
      const err = new ApiError(status, 'X', 'x')
      expect(shouldRetry(0, err)).toBe(true)
      expect(shouldRetry(1, err)).toBe(true)
      expect(shouldRetry(2, err)).toBe(false)
    }
  })

  it('error non-API (fetch statis gagal) dicoba lagi', () => {
    expect(shouldRetry(0, new TypeError('Failed to fetch'))).toBe(true)
  })

  it('4xx asli tidak dicoba lagi', () => {
    for (const status of [400, 401, 403, 404, 409])
      expect(shouldRetry(0, new ApiError(status, 'X', 'x'))).toBe(false)
  })
})
