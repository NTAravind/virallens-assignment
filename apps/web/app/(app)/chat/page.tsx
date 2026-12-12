import { Suspense } from 'react'
import { requireUser } from '@/lib/auth'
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

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-semibold tracking-tight">
        Ask your documents anything
      </h1>
      <p className="text-muted-foreground max-w-md text-sm">
        Answers come only from your uploaded documents, with citations you can
        trace back to the exact page.
      </p>
    </div>
  )
}
