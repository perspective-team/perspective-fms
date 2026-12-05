// Penjaga ukuran dan validasi di controller overlay (service dipalsukan, tanpa DB).
import { describe, expect, it, vi } from 'vitest'
import { ZodError } from 'zod'

vi.mock('server-only', () => ({}))
vi.mock('../../auth/guard', () => ({ requireAccess: async () => ({ userId: 'u1' }) }))
const preview = vi.fn(async (..._a: unknown[]) => ({ ok: 'preview' }))
const create = vi.fn(async (..._a: unknown[]) => ({ id: 'OV-0001' }))
vi.mock('./overlay.service', () => ({
  preview: (...a: unknown[]) => preview(...a),
  create: (...a: unknown[]) => create(...a),
}))

const c = await import('./overlay.controller')

const MB = 1024 * 1024

function previewReq(file: File | null, epsg?: string, headers: Record<string, string> = {}) {
  const form = new FormData()
  if (file) form.set('file', file)
  if (epsg) form.set('epsg', epsg)
  return new Request('http://x/api/site/overlays/preview', { method: 'POST', body: form, headers })
}
const dxf = new File(['0\nEOF\n'], 'a.dxf')

async function fail(p: Promise<unknown>) {
  try {
    await p
  } catch (e) {
    return e as { status: number; code: string }
  }
  throw new Error('harusnya gagal')
}

describe('overlay controller: pratinjau', () => {
  it('Content-Length lebih dari 21 MB ditolak 413 sebelum body dibaca', async () => {
    const req = previewReq(dxf, undefined, { 'content-length': String(21 * MB + 1) })
    const formData = vi.spyOn(req, 'formData')
    expect(await fail(c.previewController(req))).toMatchObject({ status: 413, code: 'DXF_TOO_BIG' })
    expect(formData).not.toHaveBeenCalled()
    expect(preview).not.toHaveBeenCalled()
  })

  it('file lebih dari 20 MB tanpa header ukuran tetap ditolak 413 (penjaga kedua)', async () => {
    const big = new File([new Uint8Array(20 * MB + 1)], 'besar.dxf')
    expect(await fail(c.previewController(previewReq(big)))).toMatchObject({
      status: 413,
      code: 'DXF_TOO_BIG',
    })
    expect(preview).not.toHaveBeenCalled()
  })

  it('epsg 4326 ditolak, tanpa epsg dipakai 32752, 32750 diteruskan', async () => {
    expect(await fail(c.previewController(previewReq(dxf, '4326')))).toBeInstanceOf(ZodError)
    expect(preview).not.toHaveBeenCalled()
    await c.previewController(previewReq(dxf))
    expect(preview).toHaveBeenLastCalledWith(expect.any(String), 'a.dxf', 32752)
    await c.previewController(previewReq(dxf, '32750'))
    expect(preview).toHaveBeenLastCalledWith(expect.any(String), 'a.dxf', 32750)
  })
})

describe('overlay controller: simpan', () => {
  const body = (data: unknown, headers: Record<string, string> = {}) =>
    new Request('http://x/api/site/overlays', {
      method: 'POST',
      body: JSON.stringify({ name: 'D', epsg: 32750, fileName: 'd.dxf', data }),
      headers,
    })
  const point = {
    type: 'Feature',
    properties: { elev: null },
    geometry: { type: 'Point', coordinates: [1, 2] },
  }

  it('Content-Length lebih dari 20 MB ditolak 413 sebelum body dibaca', async () => {
    const req = body(
      { type: 'FeatureCollection', features: [point] },
      { 'content-length': String(20 * MB + 1) },
    )
    const json = vi.spyOn(req, 'json')
    expect(await fail(c.createController(req))).toMatchObject({ status: 413, code: 'DXF_TOO_BIG' })
    expect(json).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
  })

  it('lebih dari 100.000 fitur ditolak skema (penjaga kedua), 4326 juga', async () => {
    const features = Array.from({ length: 100_001 }, () => point)
    expect(await fail(c.createController(body({ type: 'FeatureCollection', features })))).toBeInstanceOf(
      ZodError,
    )
    const line = {
      ...point,
      geometry: { type: 'LineString', coordinates: Array.from({ length: 100_001 }, () => [1, 2]) },
    }
    expect(
      await fail(c.createController(body({ type: 'FeatureCollection', features: [line] }))),
    ).toBeInstanceOf(ZodError)
    const bad = new Request('http://x/api/site/overlays', {
      method: 'POST',
      body: JSON.stringify({
        name: 'D',
        epsg: 4326,
        fileName: 'd.dxf',
        data: { type: 'FeatureCollection', features: [point] },
      }),
    })
    expect(await fail(c.createController(bad))).toBeInstanceOf(ZodError)
    expect(create).not.toHaveBeenCalled()
  })

  it('body wajar diteruskan ke service', async () => {
    const res = await c.createController(body({ type: 'FeatureCollection', features: [point] }))
    expect(res.status).toBe(201)
    expect(create).toHaveBeenCalledTimes(1)
  })
})
