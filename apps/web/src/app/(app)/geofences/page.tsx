import type { Route } from 'next'
import { redirect } from 'next/navigation'
import { enterSite } from '@/server/auth/session'

// halaman lama "Rute & Geofence": bookmark lama tetap jalan
export default async function GeofencesPage() {
  redirect(`/${(await enterSite()).siteId}/site` as Route)
}
