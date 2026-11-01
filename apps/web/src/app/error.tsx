'use client'

import { ErrorState } from '@/components/states/states'
import { tr } from '@/lib/i18n'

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
        title={tr('Halaman gagal dimuat')}
        message={tr(
          'Terjadi kesalahan saat menampilkan halaman ini. Coba muat ulang.{0}',
          error.digest ? tr(' Kode: {0}', error.digest) : '',
        )}
        onRetry={reset}
        className="max-w-lg"
      />
    </main>
  )
}
