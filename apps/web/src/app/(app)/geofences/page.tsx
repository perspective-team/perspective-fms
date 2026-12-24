import type { Route } from 'next'
import { redirect } from 'next/navigation'
import { applyRequestSite } from '@/server/site-context'

// halaman lama "Rute & Geofence": bookmark lama tetap jalan
export default async function GeofencesPage() {
  redirect(`/${(await applyRequestSite()).id}/site` as Route)
}
