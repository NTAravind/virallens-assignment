import { Suspense } from 'react'
import { requireUser } from '@/lib/auth'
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

  return (
    <div className="flex flex-col gap-3 p-6">
      <h1 className="text-xl font-semibold tracking-tight">Documents</h1>
      <div className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-8 text-center">
        <p className="text-sm font-medium">No documents yet</p>
        <p className="text-muted-foreground text-sm">
          Upload a PDF, DOCX, TXT or MD file to get started.
        </p>
      </div>
    </div>
  )
}
