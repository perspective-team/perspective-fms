import { Suspense } from 'react'
import { PageBody } from '@/components/shell/page-header'
import { LoadingRows } from '@/components/states/states'
import { UnitsView } from '@/components/units/units-view'
import { currentKeys } from '@/server/auth/access'
import { pageTitle } from '@/server/i18n'
import { applyRequestSite } from '@/server/site-context'

export const generateMetadata = pageTitle('Unit')

export default async function UnitsPage() {
  await applyRequestSite()
  const keys = await currentKeys()
  return (
    <Suspense
      fallback={
        <PageBody>
          <LoadingRows rows={8} />
        </PageBody>
      }
    >
      <UnitsView canProduction={keys.includes('production')} canFuel={keys.includes('fuel')} />
    </Suspense>
  )
}
