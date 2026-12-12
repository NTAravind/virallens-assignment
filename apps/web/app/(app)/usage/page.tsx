import { Suspense } from 'react'
import { requireUser } from '@/lib/auth'
import { Skeleton } from '@/components/ui/skeleton'

export const metadata = { title: 'Usage' }

export default function UsagePage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-4 p-6">
          <Skeleton className="h-8 w-40" />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-28 rounded-xl" />
            ))}
          </div>
        </div>
      }
    >
      <UsageContent />
    </Suspense>
  )
}

async function UsageContent() {
  await requireUser()

  return (
    <div className="flex flex-col gap-3 p-6">
      <h1 className="text-xl font-semibold tracking-tight">Usage</h1>
      <p className="text-muted-foreground text-sm">
        Your questions, tokens, and free-tier headroom will appear here.
      </p>
    </div>
  )
}
