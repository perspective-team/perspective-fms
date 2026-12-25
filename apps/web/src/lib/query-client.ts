import { QueryClient, type QueryClientConfig } from '@tanstack/react-query'
import { ApiError, shouldRetry } from './api'

const defaultOptions: QueryClientConfig['defaultOptions'] = {
  queries: {
    staleTime: 15_000,
    refetchOnWindowFocus: false,
    retry: shouldRetry,
    // bawaan 'online' menahan permintaan selama offline lalu mengirimnya sendiri saat tersambung: perintah basi terkirim
    // bermenit-menit kemudian, dan layar memuat tanpa kabar
    networkMode: 'always',
    // bawaannya mati kalau networkMode 'always'
    refetchOnReconnect: true,
  },
  mutations: { networkMode: 'always' },
}

export function createQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions })
}

/**
 * Galat yang menggantikan isi layar. Jaringan putus saat muat ulang tidak: data terakhir tetap tampil, karena bar atas
 * control room dan tablet sudah menulis sambungannya terputus.
 */
export function failed<T extends { isError: boolean; data: unknown; error: unknown }>(
  q: T,
): q is Extract<T, { isError: true }> {
  const dropped = q.error instanceof ApiError && q.error.status === 0
  return q.isError && !(dropped && q.data !== undefined)
}
