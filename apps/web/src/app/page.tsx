import type { Route } from 'next'
import { redirect } from 'next/navigation'
import { currentLanding } from '@/server/auth/session'

export const dynamic = 'force-dynamic'

export default async function Home() {
  const site = await currentLanding()
  redirect((site ? `/${site}` : '/login') as Route)
}
