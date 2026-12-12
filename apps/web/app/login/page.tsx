import { Suspense } from 'react'
import { LoginForm } from '@/components/auth/login-form'

export const metadata = { title: 'Sign in' }

export default function LoginPage() {
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-6 p-6">
      <div className="flex flex-col items-center gap-2 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">
          Chat With Your Documents
        </h1>
        <p className="text-muted-foreground text-sm">
          Sign in to ask questions about your documents.
        </p>
      </div>
      <Suspense
        fallback={
          <div className="bg-muted h-72 w-full max-w-sm animate-pulse rounded-xl" />
        }
      >
        <LoginForm />
      </Suspense>
    </div>
  )
}
