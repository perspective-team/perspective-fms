'use client'

import { ErrorState } from '@/components/states/states'

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <main className="flex min-h-dvh items-center justify-center p-10">
      <ErrorState
        title="Halaman gagal dimuat"
        message={`Terjadi kesalahan saat menampilkan halaman ini. Coba muat ulang.${error.digest ? ` Kode: ${error.digest}` : ''}`}
        onRetry={reset}
        className="max-w-lg"
      />
    </main>
  )
}
