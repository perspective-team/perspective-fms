import { redirect } from 'next/navigation'
import { homeFor } from '@/lib/nav'
import { getRoleAccess } from '@/server/auth/access'
import { currentUser } from '@/server/auth/session'
import { applyRequestSite } from '@/server/site-context'

export const dynamic = 'force-dynamic'

export default async function Home() {
  await applyRequestSite()
  const user = await currentUser()
  redirect((user && homeFor(await getRoleAccess(), user.role)) || '/login')
}
