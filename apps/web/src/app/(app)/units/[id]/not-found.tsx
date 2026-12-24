import { Truck } from 'lucide-react'
import { PageBody } from '@/components/shell/page-header'
import { SiteLink as Link } from '@/components/site-link'
import { EmptyState } from '@/components/states/states'
import { Button } from '@/components/ui/button'
import { tr } from '@/lib/i18n'
import { applyRequestLocale } from '@/server/i18n'

export default async function UnitNotFound() {
  await applyRequestLocale()
  return (
    <PageBody>
      <EmptyState
        icon={Truck}
        title={tr('Unit tidak ditemukan')}
        description={tr('Kode unit salah atau unit sudah tidak aktif.')}
        action={
          <Button asChild>
            <Link href="/units">{tr('Kembali ke daftar unit')}</Link>
          </Button>
        }
      />
    </PageBody>
  )
}
