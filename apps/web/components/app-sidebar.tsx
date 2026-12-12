'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type * as React from 'react'
import {
  BarChart3Icon,
  FileTextIcon,
  MessageSquareIcon,
  PlusIcon,
} from 'lucide-react'
import { ThemeToggle } from '@/components/theme-toggle'
import { SettingsButton } from '@/components/settings-button'
import { Button } from '@/components/ui/button'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
} from '@/components/ui/sidebar'

const NAV_ITEMS = [
  { href: '/chat', label: 'Chat', icon: MessageSquareIcon },
  { href: '/documents', label: 'Documents', icon: FileTextIcon },
  { href: '/usage', label: 'Usage', icon: BarChart3Icon },
] as const

type AppSidebarProps = {
  /** Server-rendered session section (streams in behind Suspense). */
  user: React.ReactNode
  /**
   * Conversation list nested under Chat. Rendered by the chat screen once
   * conversations load; phase 3 passes a placeholder.
   */
  conversations?: React.ReactNode
}

export function AppSidebar({ user, conversations }: AppSidebarProps) {
  const pathname = usePathname()

  return (
    <Sidebar collapsible="offcanvas">
      <SidebarHeader>
        <div className="flex items-center gap-2 px-1 py-1.5">
          <span className="bg-primary text-primary-foreground flex size-7 items-center justify-center rounded-md text-xs font-bold">
            V
          </span>
          <span className="text-sm font-semibold tracking-tight">
            ViralLens
          </span>
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV_ITEMS.map((item) => (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton
                    render={<Link href={item.href} />}
                    isActive={
                      pathname === item.href ||
                      pathname.startsWith(`${item.href}/`)
                    }
                  >
                    <item.icon />
                    <span>{item.label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarSeparator />

        <SidebarGroup className="min-h-0 flex-1 overflow-hidden">
          <SidebarGroupLabel>Conversations</SidebarGroupLabel>
          <SidebarGroupContent className="min-h-0 overflow-y-auto">
            {conversations ?? (
              <div className="text-muted-foreground px-2 py-1.5 text-sm">
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start gap-2"
                  disabled
                >
                  <PlusIcon className="size-4" />
                  New chat
                </Button>
                <p className="px-2 pt-1 text-xs">No conversations yet.</p>
              </div>
            )}
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <div className="flex items-center gap-1 px-1">
              <ThemeToggle />
              <SettingsButton />
              {user}
            </div>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
