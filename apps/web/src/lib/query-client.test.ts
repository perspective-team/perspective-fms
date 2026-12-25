// Selama offline, permintaan harus gagal saat itu juga. Ditahan lalu dikirim sendiri saat tersambung = perintah basi.
import { MutationObserver, onlineManager, QueryObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from './api'
import { createQueryClient, failed } from './query-client'

const offline = () => new ApiError(0, 'NETWORK', 'putus')
let client = createQueryClient()

beforeEach(() => {
  vi.useFakeTimers()
  client = createQueryClient()
  client.mount()
})
afterEach(() => {
  client.unmount()
  client.clear()
  onlineManager.setOnline(true)
  vi.useRealTimers()
})

it('mutasi saat offline: langsung gagal, tidak dikirim lagi saat tersambung', async () => {
  onlineManager.setOnline(false)
  const mutationFn = vi.fn(async () => Promise.reject(offline()))
  const order = new MutationObserver(client, { mutationFn })
  order.mutate().catch(() => {})
  await vi.advanceTimersByTimeAsync(0)
  expect(order.getCurrentResult()).toMatchObject({ status: 'error', isPaused: false })
  onlineManager.setOnline(true)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(mutationFn).toHaveBeenCalledTimes(1)
})

it('query saat offline: error sesudah dua kali coba lagi, dimuat ulang sendiri saat tersambung', async () => {
  onlineManager.setOnline(false)
  const queryFn = vi.fn(async () => (onlineManager.isOnline() ? 'baru' : Promise.reject(offline())))
  const query = new QueryObserver(client, { queryKey: ['x'], queryFn })
  const stop = query.subscribe(() => {})
  await vi.advanceTimersByTimeAsync(5_000)
  expect(query.getCurrentResult()).toMatchObject({ status: 'error', fetchStatus: 'idle' })
  expect(queryFn).toHaveBeenCalledTimes(3)
  onlineManager.setOnline(true)
  await vi.advanceTimersByTimeAsync(0)
  expect(query.getCurrentResult()).toMatchObject({ status: 'success', data: 'baru' })
  stop()
})

it('failed: jaringan putus tidak menghapus data yang sudah tampil, penolakan server tetap tampil', async () => {
  const answers: (() => unknown)[] = [() => 'lama']
  const query = new QueryObserver(client, {
    queryKey: ['y'],
    queryFn: async () => answers.shift()?.(),
    retry: false,
  })
  const stop = query.subscribe(() => {})
  await vi.advanceTimersByTimeAsync(0)
  const reload = async (error: Error) => {
    answers.push(() => {
      throw error
    })
    return query.refetch()
  }
  const dropped = await reload(offline())
  expect(dropped).toMatchObject({ isError: true, data: 'lama' })
  expect(failed(dropped)).toBe(false)
  for (const status of [403, 500]) expect(failed(await reload(new ApiError(status, 'X', 'x')))).toBe(true)
  stop()

  const empty = new QueryObserver(client, {
    queryKey: ['z'],
    queryFn: async () => Promise.reject(offline()),
    retry: false,
  })
  expect(failed(await empty.refetch())).toBe(true)
})
