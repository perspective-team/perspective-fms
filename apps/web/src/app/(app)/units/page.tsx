import { Suspense } from 'react'
import { LoadingRows } from '@/components/states/states'
import { UnitsView } from '@/components/units/units-view'
import { currentKeys } from '@/server/auth/access'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = pageTitle('Unit')

export default async function UnitsPage() {
  const keys = await currentKeys()
  return (
    <Suspense
      fallback={
        <div className="p-6">
          <LoadingRows rows={8} />
        </div>
      }
    >
      <UnitsView canProduction={keys.includes('production')} canFuel={keys.includes('fuel')} />
    </Suspense>
  )
}
