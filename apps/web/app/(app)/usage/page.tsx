import { Suspense } from 'react'
import { requireUser } from '@/lib/auth'
import { UsageView } from '@/components/usage/usage-view'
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
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-balance">
          Usage
        </h1>
        <p className="text-muted-foreground text-sm text-pretty">
          The requests you made and the tokens they cost. Only the numbers are
          stored — never a question or an answer.
        </p>
      </div>
      <UsageView />
    </div>
  )
}
