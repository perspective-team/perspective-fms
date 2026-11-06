import { redirect } from 'next/navigation'
import { homeFor } from '@/lib/nav'
import { getRoleAccess } from '@/server/auth/access'
import { currentUser } from '@/server/auth/session'

export const dynamic = 'force-dynamic'

export default async function Home() {
  const user = await currentUser()
  redirect((user && homeFor(await getRoleAccess(), user.role)) || '/login')
}
