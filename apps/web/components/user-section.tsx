import Link from 'next/link'
import { getSessionUser } from '@/lib/auth'
import { UserMenu } from '@/components/user-menu'

/**
 * Server component that streams the signed-in user into the sidebar footer.
 * Sits behind a Suspense boundary in the app layout (cache components rule:
 * session reads must not block the static shell).
 */
export async function UserSection() {
  const user = await getSessionUser()
  if (!user) {
    return (
      <Link
        href="/login"
        className="text-muted-foreground hover:text-foreground min-w-0 flex-1 truncate px-2 text-sm underline-offset-4 hover:underline"
      >
        Sign in
      </Link>
    )
  }
  return <UserMenu email={user.email} />
}
