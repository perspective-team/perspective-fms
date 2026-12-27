import { QueryCache, QueryClient, type QueryClientConfig } from '@tanstack/react-query'
import { create } from 'zustand'
import { ApiError, shouldRetry } from './api'

/** Server tidak terjangkau. Jawaban apa pun, termasuk penolakan, berarti tersambung. */
const dropped = (error: unknown) => error instanceof ApiError && error.status === 0

/**
 * Permintaan terakhir tidak sampai ke server. Stream yang sudah terbuka bisa tetap terlihat hidup, jadi penanda sambungan
 * di bar atas control room dan tablet memakai ini juga.
 */
export const useRequestsFailing = create(() => false)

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
    // data lama yang tetap tampil (`failed`) harus menyusul begitu server terjangkau, juga di layar tanpa polling
    // cuma kalau ada data: muat ulang tanpa data membuat layar galat berkedip jadi skeleton
    refetchInterval: (q) => (dropped(q.state.error) && q.state.data !== undefined ? 30_000 : false),
  },
  mutations: { networkMode: 'always' },
}

export function createQueryClient(): QueryClient {
  const queryCache = new QueryCache({
    // selain ApiError (mis. fetch mentah saat putus) tidak membuktikan apa-apa soal sambungan
    onError: (error) => {
      if (error instanceof ApiError) useRequestsFailing.setState(dropped(error))
    },
    onSuccess: () => useRequestsFailing.setState(false),
  })
  return new QueryClient({ queryCache, defaultOptions })
}

/**
 * Galat yang menggantikan isi layar. Jaringan putus saat muat ulang tidak: data terakhir tetap tampil, karena bar atas
 * menulis "Terputus" (`useRequestsFailing`). Layar tanpa penanda itu memakai `isError`.
 */
export function failed<T extends { isError: boolean; data: unknown; error: unknown }>(
  q: T,
): q is Extract<T, { isError: true }> {
  return q.isError && !(dropped(q.error) && q.data !== undefined)
}
