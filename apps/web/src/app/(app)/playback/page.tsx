import type { Metadata } from 'next'
import { Suspense } from 'react'
import { PlaybackView } from '@/components/playback/playback-view'

export const metadata: Metadata = { title: 'Playback' }

export default function PlaybackPage() {
  return (
    <Suspense>
      <PlaybackView />
    </Suspense>
  )
}
