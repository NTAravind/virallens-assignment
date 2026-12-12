import { Suspense } from 'react'
import { requireUser } from '@/lib/auth'
import { ChatView } from '@/components/chat/chat-view'
import { Skeleton } from '@/components/ui/skeleton'

export const metadata = { title: 'Chat' }

export default function ChatPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-full flex-col gap-3 p-6">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-4 w-96 max-w-full" />
          <div className="mt-auto">
            <Skeleton className="h-24 w-full rounded-xl" />
          </div>
        </div>
      }
    >
      <ChatContent />
    </Suspense>
  )
}

async function ChatContent() {
  await requireUser()

  return <ChatView />
}
