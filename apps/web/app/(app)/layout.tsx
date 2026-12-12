import { Suspense } from 'react'
import type { ReactNode } from 'react'
import { AiSettingsProvider } from '@/components/ai-settings-provider'
import { AppSidebar } from '@/components/app-sidebar'
import { UserSection } from '@/components/user-section'
import { Skeleton } from '@/components/ui/skeleton'
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar'

/**
 * Every screen in this group reads the Supabase session (`getClaims()` is
 * time-dependent), which cannot be prerendered into the static shell. The
 * session UI already streams behind <Suspense>; opting the segment out of
 * instant-navigation validation stops Next from prerendering the read just to
 * validate it (see docs/ai-log.md, phase 4).
 */
export const instant = false

/**
 * Shared shell for the three product screens (Chat, Documents, Usage).
 * Authentication is enforced by proxy.ts (verified claims) and re-checked in
 * each page via requireUser(); this layout only owns chrome.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AiSettingsProvider>
      <SidebarProvider>
        <AppSidebar
          user={
            <Suspense
              fallback={<Skeleton className="h-8 min-w-0 flex-1 rounded-md" />}
            >
              <UserSection />
            </Suspense>
          }
        />
        <SidebarInset>
          <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3 md:hidden">
            <SidebarTrigger />
            <span className="text-sm font-medium tracking-tight">
              ViralLens
            </span>
          </header>
          {children}
        </SidebarInset>
      </SidebarProvider>
    </AiSettingsProvider>
  )
}
