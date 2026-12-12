import { Suspense } from 'react'
import type { ReactNode } from 'react'
import { AppSidebar } from '@/components/app-sidebar'
import { UserSection } from '@/components/user-section'
import { Skeleton } from '@/components/ui/skeleton'
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar'

/**
 * Shared shell for the three product screens (Chat, Documents, Usage).
 * Authentication is enforced by proxy.ts (verified claims) and re-checked in
 * each page via requireUser(); this layout only owns chrome.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <SidebarProvider>
      <AppSidebar
        user={
          <Suspense fallback={<Skeleton className="h-9 w-full" />}>
            <UserSection />
          </Suspense>
        }
      />
      <SidebarInset>
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3 md:hidden">
          <SidebarTrigger />
          <span className="text-sm font-medium tracking-tight">ViralLens</span>
        </header>
        {children}
      </SidebarInset>
    </SidebarProvider>
  )
}
