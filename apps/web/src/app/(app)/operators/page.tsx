import { OperatorsView } from '@/components/operators/operators-view'
import { currentKeys } from '@/server/auth/access'
import { pageTitle } from '@/server/i18n'
import { applyRequestSite } from '@/server/site-context'

export const generateMetadata = pageTitle('Operator')

export default async function OperatorsPage() {
  await applyRequestSite()
  const keys = await currentKeys()
  return <OperatorsView canEdit={keys.includes('master')} />
}
