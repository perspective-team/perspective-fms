import { redirect } from 'next/navigation'

// halaman lama "Rute & Geofence": bookmark lama tetap jalan
export default function GeofencesPage() {
  redirect('/site')
}
