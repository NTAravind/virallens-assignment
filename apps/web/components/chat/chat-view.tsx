'use client'

import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport, type UIMessage } from 'ai'
import type {
  ChatMessageMetadata,
  ChatStatusDataPart,
  CitationDataPart,
  DocumentSummary,
} from '@virallens/shared'
import { AlertCircleIcon, CopyIcon, RefreshCcwIcon } from 'lucide-react'
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from '@/components/ai-elements/conversation'
import {
  Message,
  MessageAction,
  MessageActions,
  MessageContent,
} from '@/components/ai-elements/message'
import { ModelSelector } from '@/components/ai-elements/model-selector'
import {
  Context,
  ContextContent,
  ContextTrigger,
  ContextUsage,
} from '@/components/ai-elements/context'
import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  type PromptInputMessage,
} from '@/components/ai-elements/prompt-input'
import { Suggestion, Suggestions } from '@/components/ai-elements/suggestion'
import { ChatSources } from '@/components/chat/chat-sources'
import { CitationResponse } from '@/components/chat/citation-response'
import { useAiSettings } from '@/components/ai-settings-provider'
import {
  authorizedFetch,
  CHAT_API_URL,
  getConversation,
  storedToUiMessages,
} from '@/lib/chat'
import { listDocuments } from '@/lib/documents'

/** The citations that belong to one message. */
function citationsOf(message: UIMessage): CitationDataPart[] {
  return message.parts
    .filter((part) => part.type === 'data-citation')
    .map((part) => (part as { data: CitationDataPart }).data)
}

/** The last status the server reported for a message. */
function statusOf(message: UIMessage): ChatStatusDataPart | null {
  const statuses = message.parts.filter((part) => part.type === 'data-status')
  const last = statuses[statuses.length - 1]
  return last ? (last as { data: ChatStatusDataPart }).data : null
}

/** The text of a message (the user turn is plain text). */
function textOf(message: UIMessage): string {
  return message.parts
    .filter((part) => part.type === 'text')
    .map((part) => (part as { text: string }).text)
    .join('')
}

/**
 * The chat screen.
 *
 * The transport talks to the Express API (`POST /api/v1/chat`) with the
 * caller's access token; the answer streams back as an AI SDK UI message
 * stream, with the citations arriving as data parts before the text.
 */
export function ChatView() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const paramId = searchParams.get('conversation')
  const deepLinkQuestion = searchParams.get('q')
  const { defaults, settings, catalog } = useAiSettings()

  const [conversationId, setConversationId] = useState<string | null>(null)
  const [modelId, setModelId] = useState<string | null>(null)
  const [documents, setDocuments] = useState<DocumentSummary[]>([])
  const [input, setInput] = useState('')
  // The conversation that is currently in the message list — used to skip
  // the reload when the URL changes to the conversation we just created.
  const loadedRef = useRef<string | null>(null)
  // The deep-linked question is sent once, then dropped from the URL.
  const deepLinkSentRef = useRef(false)

  const transport = useMemo(
    () =>
      new DefaultChatTransport<UIMessage>({
        api: CHAT_API_URL,
        fetch: authorizedFetch,
        body: {
          conversationId: conversationId ?? undefined,
          modelId: modelId ?? defaults?.chatModel,
          documentIds: [],
          parseModel: settings?.parseModel,
          rewriteModel: settings?.rewriteModel,
        },
      }),
    [
      conversationId,
      modelId,
      defaults?.chatModel,
      settings?.parseModel,
      settings?.rewriteModel,
    ],
  )

  const { messages, sendMessage, status, error, setMessages, regenerate } =
    useChat<UIMessage>({
      transport,
      onData: (part) => {
        if (part.type === 'data-conversation') {
          const data = part.data as { conversationId?: string } | undefined
          if (!data?.conversationId) return
          loadedRef.current = data.conversationId
          setConversationId(data.conversationId)
          router.replace(`/chat?conversation=${data.conversationId}`, {
            scroll: false,
          })
        }
      },
    })

  // Load the selected conversation (or clear the thread for a new chat).
  useEffect(() => {
    let cancelled = false
    async function load() {
      // Yield first: the state updates then happen outside the effect body.
      await Promise.resolve()
      if (cancelled) return

      if (!paramId) {
        loadedRef.current = null
        setConversationId(null)
        setMessages([])
        return
      }
      if (loadedRef.current === paramId) return

      loadedRef.current = paramId
      setConversationId(paramId)
      const { conversation } = await getConversation(paramId)
      if (cancelled || !conversation) return
      setMessages(storedToUiMessages(conversation.messages))
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [paramId, setMessages])

  // The suggestion chips come from the parsed documents.
  useEffect(() => {
    let cancelled = false
    async function load() {
      const { documents: loaded } = await listDocuments()
      if (cancelled) return
      setDocuments(loaded.filter((document) => document.status === 'ready'))
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])

  // A question can be handed over from the documents screen (`?q=`): it is
  // sent once and then removed from the URL.
  useEffect(() => {
    if (!deepLinkQuestion || deepLinkSentRef.current) return
    deepLinkSentRef.current = true
    const question = deepLinkQuestion
    void Promise.resolve().then(() => {
      void sendMessage({ text: question })
      router.replace('/chat', { scroll: false })
    })
  }, [deepLinkQuestion, router, sendMessage])

  const suggestions = useMemo(
    () =>
      documents.flatMap((document) => document.suggestedQuestions).slice(0, 4),
    [documents],
  )

  function submit(message: PromptInputMessage) {
    const text = message.text.trim()
    if (!text) return
    void sendMessage({ text })
    setInput('')
  }

  const lastMessage = messages[messages.length - 1]
  const liveStatus =
    status === 'streaming' && lastMessage ? statusOf(lastMessage) : null

  // The context indicator: the tokens of the last answer against the
  // context window of the model that produced it.
  const activeModelId = modelId ?? defaults?.chatModel ?? undefined
  const activeModel = catalog.find((model) => model.id === activeModelId)
  const lastAssistant = [...messages]
    .reverse()
    .find((message) => message.role === 'assistant')
  const metadata = lastAssistant?.metadata as ChatMessageMetadata | undefined
  const usage = metadata?.usage
  const usedTokens = (usage?.inputTokens ?? 0) + (usage?.outputTokens ?? 0)
  const maxTokens = activeModel?.contextWindow ?? 0

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-3 border-b px-4 py-2">
        <p className="text-muted-foreground truncate text-sm">
          Answers come only from your documents, with citations.
        </p>
        <div className="flex items-center gap-1">
          {usage && maxTokens > 0 ? (
            <Context
              usedTokens={usedTokens}
              maxTokens={maxTokens}
              usage={usage}
              modelId={activeModelId}
            >
              <ContextTrigger />
              <ContextContent>
                <ContextUsage />
              </ContextContent>
            </Context>
          ) : null}
          <ModelSelector value={modelId ?? undefined} onChange={setModelId} />
        </div>
      </div>

      <Conversation className="min-h-0 flex-1">
        <ConversationContent className="mx-auto w-full max-w-3xl">
          {messages.length === 0 ? (
            <ConversationEmptyState>
              <div className="space-y-1">
                <h3 className="text-sm font-medium text-balance">
                  Ask your documents anything
                </h3>
                <p className="text-muted-foreground text-sm text-pretty">
                  {documents.length === 0
                    ? 'Upload a document first — the answers are grounded in what you upload.'
                    : 'The answer is grounded in your documents and cites the page it came from.'}
                </p>
              </div>
              {suggestions.length > 0 ? (
                <Suggestions className="max-w-lg">
                  {suggestions.map((question) => (
                    <Suggestion
                      key={question}
                      suggestion={question}
                      onClick={(value) => void sendMessage({ text: value })}
                    />
                  ))}
                </Suggestions>
              ) : null}
            </ConversationEmptyState>
          ) : null}

          {messages.map((message) => {
            const citations = citationsOf(message)
            const text = textOf(message)
            const isAssistant = message.role === 'assistant'
            return (
              <Fragment key={message.id}>
                {text ? (
                  <Message from={message.role}>
                    <MessageContent>
                      {isAssistant ? (
                        <CitationResponse text={text} citations={citations} />
                      ) : (
                        <p className="whitespace-pre-wrap">{text}</p>
                      )}
                    </MessageContent>
                  </Message>
                ) : null}
                {/* The sources only belong to an answer: when the model call
                    failed, the citations were retrieved but nothing was
                    written, so no source panel is shown. */}
                {isAssistant && text ? (
                  <ChatSources citations={citations} />
                ) : null}
                {isAssistant && message.id === lastMessage?.id ? (
                  <MessageActions>
                    <MessageAction
                      label="Retry"
                      onClick={() => void regenerate()}
                    >
                      <RefreshCcwIcon className="size-3" />
                    </MessageAction>
                    <MessageAction
                      label="Copy"
                      onClick={() => void navigator.clipboard.writeText(text)}
                    >
                      <CopyIcon className="size-3" />
                    </MessageAction>
                  </MessageActions>
                ) : null}
              </Fragment>
            )
          })}

          {liveStatus && !textOf(lastMessage) ? (
            <p className="text-muted-foreground text-sm">
              {liveStatus.message}
            </p>
          ) : null}

          {error ? (
            <p className="text-destructive flex items-center gap-2 text-sm">
              <AlertCircleIcon className="size-4" />
              {error.message}
            </p>
          ) : null}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>

      <div className="mx-auto w-full max-w-3xl px-4 pb-4">
        <PromptInput onSubmit={submit}>
          <PromptInputBody>
            <PromptInputTextarea
              value={input}
              onChange={(event) => setInput(event.currentTarget.value)}
              placeholder="Ask a question about your documents…"
            />
          </PromptInputBody>
          <PromptInputFooter>
            <div />
            <PromptInputSubmit
              status={
                status === 'streaming'
                  ? 'streaming'
                  : status === 'submitted'
                    ? 'submitted'
                    : 'ready'
              }
              disabled={!input.trim()}
            />
          </PromptInputFooter>
        </PromptInput>
      </div>
    </div>
  )
}
