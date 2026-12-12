import { Suspense } from 'react'
import { requireUser } from '@/lib/auth'
import { DocumentsView } from '@/components/documents/documents-view'
import { Skeleton } from '@/components/ui/skeleton'

export const metadata = { title: 'Documents' }

export default function DocumentsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-4 p-6">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-40 w-full rounded-xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      }
    >
      <DocumentsContent />
    </Suspense>
  )
}

async function DocumentsContent() {
  await requireUser()

  return <DocumentsView />
}
