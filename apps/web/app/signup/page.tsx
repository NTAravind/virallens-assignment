import { Suspense } from 'react'
import { SignupForm } from '@/components/auth/signup-form'

export const metadata = { title: 'Create account' }

export default function SignupPage() {
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-6 p-6">
      <div className="flex flex-col items-center gap-2 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">
          Chat With Your Documents
        </h1>
        <p className="text-muted-foreground text-sm">
          Create an account to upload your documents.
        </p>
      </div>
      <Suspense
        fallback={
          <div className="bg-muted h-72 w-full max-w-sm animate-pulse rounded-xl" />
        }
      >
        <SignupForm />
      </Suspense>
    </div>
  )
}
