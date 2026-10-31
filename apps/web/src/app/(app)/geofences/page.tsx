import type { Metadata } from 'next'
import { EditorView } from '@/components/geofences/editor-view'

export const metadata: Metadata = { title: 'Rute & Geofence' }

export default function GeofencesPage() {
  return <EditorView />
}
