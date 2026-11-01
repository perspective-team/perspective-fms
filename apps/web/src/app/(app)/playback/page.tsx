import { Suspense } from 'react'
import { PlaybackView } from '@/components/playback/playback-view'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = pageTitle('Playback')

export default function PlaybackPage() {
  return (
    <Suspense>
      <PlaybackView />
    </Suspense>
  )
}
