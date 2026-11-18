// DbWriter (#5): error sementara tidak menelan pekerjaan, error data dilewati, antrian tidak terkunci.
import type { Db } from '@fms/db'
import type { Logger } from 'pino'
import { describe, expect, it, vi } from 'vitest'
import { DbWriter, isTransient } from './writer'

const log = { error: vi.fn() } as unknown as Logger
const err = (code: string) => Object.assign(new Error(code), { code })

describe('DbWriter', () => {
  it('koneksi putus: flush gagal, job tetap di antrian berurutan lalu jalan di flush berikutnya', async () => {
    const w = new DbWriter({} as Db, log)
    const done: string[] = []
    let down = true
    w.enqueue('a', async () => {
      done.push('a')
    })
    w.enqueue('b', async () => {
      if (down) throw err('ECONNREFUSED')
      done.push('b')
    })
    w.enqueue('c', async () => {
      done.push('c')
    })
    await expect(w.flush()).rejects.toMatchObject({ code: 'ECONNREFUSED' })
    expect(done).toEqual(['a'])
    expect(w.backlog).toBe(2)
    down = false
    await w.flush()
    expect(done).toEqual(['a', 'b', 'c'])
    expect(w.backlog).toBe(0)
  })

  it('error data (23505) dicatat lalu dilewati', async () => {
    const w = new DbWriter({} as Db, log)
    const done: string[] = []
    w.enqueue('dup', async () => {
      throw err('23505')
    })
    w.enqueue('next', async () => {
      done.push('next')
    })
    await w.flush()
    expect(done).toEqual(['next'])
  })

  it('isTransient', () => {
    for (const c of ['08006', '40001', '40P01', '53300', '57P01', 'ECONNRESET', 'CONNECTION_CLOSED'])
      expect(isTransient(err(c))).toBe(true)
    for (const c of ['23505', '22P02', '42601']) expect(isTransient(err(c))).toBe(false)
  })
})
