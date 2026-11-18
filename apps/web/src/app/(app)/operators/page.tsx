import { OperatorsView } from '@/components/operators/operators-view'
import { currentKeys } from '@/server/auth/access'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = pageTitle('Operator')

export default async function OperatorsPage() {
  const keys = await currentKeys()
  return <OperatorsView canEdit={keys.includes('master')} />
}
