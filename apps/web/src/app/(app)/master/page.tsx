import type { Metadata } from 'next'
import { MasterView } from '@/components/master/master-view'

export const metadata: Metadata = { title: 'Master Data' }

export default function MasterPage() {
  return <MasterView />
}
