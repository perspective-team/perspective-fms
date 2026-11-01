import { Suspense } from 'react'
import { ChatView } from '@/components/chat/chat-view'
import { localized } from '@/lib/i18n'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = localized(localized(pageTitle('Komunikasi')))

export default function ChatPage() {
  return (
    <Suspense>
      <ChatView />
    </Suspense>
  )
}
