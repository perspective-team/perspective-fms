import { useEffect } from 'react'
import { ApiError } from '@/lib/api'

/** Halaman lintas site tidak punya stream yang menutup sesi: akun yang mati atau wajib ganti password terlihat dari API. */
export function useAccountGuard(error: unknown): void {
  const failure = error instanceof ApiError ? error : null
  useEffect(() => {
    if (failure?.status === 401) window.location.assign('/login')
    if (failure?.code === 'PASSWORD_CHANGE_REQUIRED') window.location.assign('/password')
  }, [failure])
}
