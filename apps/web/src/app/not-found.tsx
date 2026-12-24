import { Wordmark } from '@/components/brand/logo'
import { Button } from '@/components/ui/button'
import { tr } from '@/lib/i18n'
import { applyRequestLocale } from '@/server/i18n'

export default async function NotFound() {
  await applyRequestLocale()
  return (
    <main className="flex min-h-dvh flex-col items-start justify-center gap-6 px-10">
      <Wordmark />
      <div className="flex flex-col gap-2">
        <h1 className="text-title font-semibold text-ink">{tr('Halaman tidak ditemukan')}</h1>
        <p className="text-ui text-ink-2">
          {tr('Alamat ini tidak ada atau sudah dipindah. Kembali ke halaman utama.')}
        </p>
      </div>
      <Button asChild>
        {/* tanpa awalan site: alamat ini bisa di bawah site yang tidak ada atau tidak boleh dibuka */}
        <a href="/">{tr('Ke halaman utama')}</a>
      </Button>
    </main>
  )
}
