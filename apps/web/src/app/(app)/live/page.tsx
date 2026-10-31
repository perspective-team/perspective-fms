import type { Metadata } from 'next'
import { LiveView } from '@/components/live/live-view'

export const metadata: Metadata = { title: 'Peta Live' }

export default function LivePage() {
  return <LiveView />
}
