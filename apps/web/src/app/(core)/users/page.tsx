import { notFound } from 'next/navigation'
import { UsersView } from '@/components/users/users-view'
import { localized } from '@/lib/i18n'
import { accountLinks, currentAccess, pageAccount } from '@/server/auth/session'
import { applyRequestLocale, pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Pengguna|judul')))

export default async function UsersPage() {
  await applyRequestLocale()
  const account = await pageAccount()
  const { sites } = await currentAccess()
  if (!accountLinks(account, sites).users) notFound()
  return <UsersView />
}
