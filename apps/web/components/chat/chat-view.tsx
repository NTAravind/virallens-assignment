'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport, type UIMessage } from 'ai'
import { AnimatePresence, motion } from 'motion/react'
import type {
  ChatMessageMetadata,
  ChatStatusDataPart,
  CitationDataPart,
  DocumentSummary,
} from '@virallens/shared'
import {
  AlertCircleIcon,
  CheckIcon,
  CopyIcon,
  FileSearchIcon,
  RefreshCcwIcon,
} from 'lucide-react'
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
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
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

  function copyAnswer(id: string, text: string) {
    void navigator.clipboard.writeText(text)
    setCopiedId(id)
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    copyTimerRef.current = setTimeout(() => setCopiedId(null), 1800)
  }

  const lastMessage = messages[messages.length - 1]
  const liveStatus =
    status === 'streaming' && lastMessage ? statusOf(lastMessage) : null
  const isWaitingForReply =
    (status === 'submitted' || status === 'streaming') &&
    (!lastMessage || lastMessage.role !== 'assistant' || !textOf(lastMessage))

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
      <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b px-4">
        <p className="text-muted-foreground truncate text-xs sm:text-sm">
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
        </div>
      </div>

      <Conversation className="min-h-0 flex-1">
        <ConversationContent className="mx-auto w-full max-w-3xl">
          {messages.length === 0 ? (
            <ConversationEmptyState>
              <div className="bg-muted/60 text-muted-foreground mb-1 flex size-11 items-center justify-center rounded-xl border">
                <FileSearchIcon className="size-5" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-semibold tracking-tight text-balance">
                  Ask your documents anything
                </h3>
                <p className="text-muted-foreground max-w-md text-sm text-pretty">
                  {documents.length === 0
                    ? 'Upload a document first — the answers are grounded in what you upload.'
                    : 'The answer is grounded in your documents and cites the page it came from.'}
                </p>
              </div>
              {suggestions.length > 0 ? (
                <Suggestions className="mt-2 max-w-xl">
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
            const isStreamingThis =
              isAssistant &&
              status === 'streaming' &&
              message.id === lastMessage?.id
            const isCopied = copiedId === message.id
            if (!text) return null
            return (
              <div key={message.id} className="flex flex-col gap-2.5">
                <Message from={message.role}>
                  <MessageContent>
                    {isAssistant ? (
                      <CitationResponse
                        text={text}
                        citations={citations}
                        isAnimating={isStreamingThis}
                      />
                    ) : (
                      <p className="leading-relaxed whitespace-pre-wrap">
                        {text}
                      </p>
                    )}
                  </MessageContent>
                </Message>
                {/* The sources only belong to an answer: when the model call
                    failed, the citations were retrieved but nothing was
                    written, so no source panel is shown. */}
                {isAssistant ? <ChatSources citations={citations} /> : null}
                {isAssistant &&
                message.id === lastMessage?.id &&
                !isStreamingThis ? (
                  <MessageActions className="-mt-1">
                    <MessageAction
                      label="Retry"
                      onClick={() => void regenerate()}
                    >
                      <RefreshCcwIcon className="size-3.5" />
                    </MessageAction>
                    <MessageAction
                      label={isCopied ? 'Copied' : 'Copy'}
                      onClick={() => copyAnswer(message.id, text)}
                    >
                      <AnimatePresence mode="wait" initial={false}>
                        <motion.span
                          key={isCopied ? 'check' : 'copy'}
                          initial={{
                            opacity: 0,
                            scale: 0.25,
                            filter: 'blur(4px)',
                          }}
                          animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                          exit={{
                            opacity: 0,
                            scale: 0.25,
                            filter: 'blur(4px)',
                          }}
                          transition={{
                            type: 'spring',
                            duration: 0.25,
                            bounce: 0,
                          }}
                          className="inline-flex items-center justify-center"
                        >
                          {isCopied ? (
                            <CheckIcon className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <CopyIcon className="size-3.5" />
                          )}
                        </motion.span>
                      </AnimatePresence>
                    </MessageAction>
                  </MessageActions>
                ) : null}
              </div>
            )
          })}

          {isWaitingForReply ? (
            <TypingIndicator
              label={liveStatus?.message ?? 'Searching your documents…'}
            />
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
            <ModelSelector
              value={modelId ?? undefined}
              onChange={setModelId}
              align="start"
              className="hover:bg-muted/60 h-8 w-auto max-w-[15rem] border-0 bg-transparent px-2 text-xs shadow-none"
            />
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

/** Animated three-dot typing indicator shown while the agent is preparing a reply. */
function TypingIndicator({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="text-muted-foreground flex items-center gap-2.5 py-1 text-sm"
    >
      <span
        aria-hidden="true"
        className="bg-muted/70 inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5"
      >
        <span
          className="bg-foreground/60 size-1.5 rounded-full"
          style={{ animation: 'typing-dot 1.2s infinite ease-in-out 0ms' }}
        />
        <span
          className="bg-foreground/60 size-1.5 rounded-full"
          style={{ animation: 'typing-dot 1.2s infinite ease-in-out 180ms' }}
        />
        <span
          className="bg-foreground/60 size-1.5 rounded-full"
          style={{ animation: 'typing-dot 1.2s infinite ease-in-out 360ms' }}
        />
      </span>
      <span className="text-xs font-medium">{label}</span>
    </div>
  )
}
