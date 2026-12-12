'use client'

import { useEffect, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import type { ConversationSummary } from '@virallens/shared'
import { MessageSquareIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import {
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar'
import { deleteConversation, listConversations } from '@/lib/chat'

/**
 * The conversation list nested under "Chat" in the sidebar.
 *
 * It is loaded by the browser (the list belongs to the signed-in user) and
 * refreshed whenever the URL points at another conversation — that is the
 * moment a new thread exists.
 */
export function ConversationList() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const activeId = searchParams.get('conversation')

  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function load() {
      const { conversations: list } = await listConversations()
      if (cancelled) return
      setConversations(list)
      setLoaded(true)
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [activeId])

  async function remove(id: string) {
    const ok = await deleteConversation(id)
    if (!ok) return
    setConversations((current) => current.filter((item) => item.id !== id))
    if (id === activeId) router.push('/chat')
  }

  return (
    <div className="flex min-h-0 flex-col gap-1">
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton onClick={() => router.push('/chat')}>
            <PlusIcon className="size-4" />
            <span>New chat</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>

      {loaded && conversations.length === 0 ? (
        <p className="text-muted-foreground px-2 py-1.5 text-xs">
          No conversations yet.
        </p>
      ) : null}

      <SidebarMenu>
        {conversations.map((conversation) => (
          <SidebarMenuItem key={conversation.id}>
            <SidebarMenuButton
              isActive={pathname === '/chat' && conversation.id === activeId}
              onClick={() =>
                router.push(`/chat?conversation=${conversation.id}`)
              }
            >
              <MessageSquareIcon className="size-4 shrink-0" />
              <span className="truncate text-left">{conversation.title}</span>
            </SidebarMenuButton>
            <SidebarMenuAction
              showOnHover
              aria-label={`Delete ${conversation.title}`}
              className="text-muted-foreground hover:text-destructive"
              onClick={() => void remove(conversation.id)}
            >
              <Trash2Icon className="size-3.5" />
            </SidebarMenuAction>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </div>
  )
}
