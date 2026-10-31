import Link from 'next/link'
import { Wordmark } from '@/components/brand/logo'
import { Button } from '@/components/ui/button'

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-start justify-center gap-6 px-10">
      <Wordmark />
      <div className="flex flex-col gap-2">
        <h1 className="text-title font-semibold text-ink">Halaman tidak ditemukan</h1>
        <p className="text-ui text-ink-2">
          Alamat ini tidak ada atau sudah dipindah. Kembali ke halaman utama.
        </p>
      </div>
      <Button asChild>
        <Link href="/">Ke halaman utama</Link>
      </Button>
    </main>
  )
}
