import {
  convertToModelMessages,
  createUIMessageStream,
  pipeUIMessageStreamToResponse,
  streamText,
  type UIMessage,
} from 'ai'
import { google } from '@ai-sdk/google'
import { chatRequestSchema, validateCitations } from '@virallens/shared'
import { Router } from 'express'
import { auth, requireAuth } from '../middleware/auth.js'
import { env } from '../env.js'
import {
  buildCitations,
  buildContext,
  buildUserPrompt,
  CHAT_SYSTEM_PROMPT,
  extractQuestion,
  refusalMessage,
} from '../lib/chat-prompt.js'
import {
  ensureConversation,
  persistAssistantMessage,
  persistUserMessage,
  recordUsage,
} from '../lib/conversations.js'
import { fetchChatModels, resolveDefaultModel } from '../lib/model-catalog.js'
import { isDailyQuotaExceeded, isRateLimited } from '../lib/provider-errors.js'
import { retrieve } from '../lib/retrieval.js'
import { rewriteContext } from '../lib/rewrite.js'

/**
 * `POST /api/v1/chat` — the grounded chat endpoint.
 *
 * The flow is deliberately strict (R1):
 *
 * 1. The caller's JWT is verified; every database call runs with that
 *    user's RLS policies.
 * 2. The question is embedded and the hybrid search runs over the **current**
 *    versions of the user's documents.
 * 3. The **gate**: no chunks, or a best score below `GATE_MIN_SCORE`, means
 *    the model is never called — the answer is a refusal.
 * 4. The retrieved context is rewritten (optional) and then handed to the
 *    chat model inside a prompt-injection-resistant fence.
 * 5. The answer streams back as an AI SDK UI message stream; the citations
 *    are sent as data parts *before* the text, so the UI can resolve the
 *    `[n]` markers while they stream in.
 */

export const chatRouter = Router()

/**
 * Pick a model the provider actually offers (never an arbitrary id).
 *
 * The catalog is fetched live from the provider; a model id that is not in
 * it is ignored, and the first model this key can call is the fallback. When
 * the provider cannot be reached the request fails — a hard-coded id would
 * be a guess that may not exist for this key.
 */
async function resolveModel(candidate: string | undefined): Promise<string> {
  const catalog = await fetchChatModels()
  if (candidate && catalog.some((model) => model.id === candidate)) {
    return candidate
  }
  const fallback = await resolveDefaultModel(catalog)
  return fallback.id
}

chatRouter.post('/chat', requireAuth, async (req, res, next) => {
  const startedAt = Date.now()

  try {
    const { userId, supabase } = auth(req)
    const parsed = chatRequestSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid_request' })
      return
    }
    const body = parsed.data

    const question = extractQuestion(body.messages)
    if (!question) {
      res.status(400).json({ error: 'empty_message' })
      return
    }

    let chatModel: string
    let rewriteModel: string
    try {
      chatModel = await resolveModel(body.modelId)
      rewriteModel = await resolveModel(body.rewriteModel)
    } catch (err) {
      console.error('[chat] model catalog unavailable:', err)
      res.status(503).json({ error: 'models_unavailable' })
      return
    }

    const conversation = await ensureConversation(
      supabase,
      userId,
      body.conversationId,
      question,
      chatModel,
      body.documentIds ?? [],
    )

    const lastUserMessage = [...body.messages]
      .reverse()
      .find((message) => message.role === 'user')
    if (lastUserMessage) {
      await persistUserMessage(
        supabase,
        userId,
        conversation.id,
        lastUserMessage,
      )
    }

    // Abort the model call when the browser disconnects.
    const abortController = new AbortController()
    res.on('close', () => {
      if (!res.writableEnded) abortController.abort()
    })

    // The id of the assistant message — generated here so the stored row and
    // the streamed message share it.
    const assistantMessageId = crypto.randomUUID()

    const stream = createUIMessageStream<UIMessage>({
      originalMessages: body.messages as UIMessage[],
      generateId: () => assistantMessageId,
      onError: (error) => {
        if (isDailyQuotaExceeded(error)) {
          return 'The free tier is rate limited right now — its daily quota is used up, so no answer was generated. Try again after the quota resets.'
        }
        if (isRateLimited(error)) {
          return 'The provider is rate limiting the requests right now. Please try again in a moment.'
        }
        return 'The answer could not be generated. Please try again.'
      },
      async execute({ writer }) {
        // The conversation id travels with the stream so the browser can
        // put it in the URL right away.
        writer.write({
          type: 'data-conversation',
          data: { conversationId: conversation.id },
        })

        // The retrieval runs inside the stream so the UI can say what is
        // happening instead of showing an empty bubble.
        writer.write({
          type: 'data-status',
          data: { status: 'retrieving', message: 'Searching your documents…' },
        })

        let retrieval
        try {
          retrieval = await retrieve({
            query: question,
            supabase,
            documentIds: body.documentIds ?? [],
            gateMinScore: env.GATE_MIN_SCORE,
            onRateLimit: (attempt, delayMs) => {
              writer.write({
                type: 'data-status',
                data: {
                  status: 'rate_limited',
                  message: `Rate limited, retrying (attempt ${attempt}, ${Math.round(delayMs / 1000)}s)…`,
                },
              })
            },
          })
        } catch (err) {
          console.error('[chat] retrieval failed:', err)
          writer.write({ type: 'start', messageId: assistantMessageId })
          writer.write({ type: 'start-step' })
          writer.write({
            type: 'data-status',
            data: {
              status: 'error',
              message: 'The search could not be completed.',
            },
          })
          const errorText =
            'The search over your documents failed, so I could not answer. Please try again in a moment.'
          writer.write({ type: 'text-start', id: 'error-text' })
          writer.write({
            type: 'text-delta',
            id: 'error-text',
            delta: errorText,
          })
          writer.write({ type: 'text-end', id: 'error-text' })
          writer.write({ type: 'finish-step' })
          writer.write({ type: 'finish' })

          await recordUsage(supabase, userId, {
            kind: 'chat',
            modelId: chatModel,
            latencyMs: Date.now() - startedAt,
            status: 'error',
            conversationId: conversation.id,
          })
          return
        }

        const citations = retrieval.refused
          ? []
          : buildCitations(retrieval.chunks)
        const context = retrieval.refused ? [] : buildContext(retrieval.chunks)

        if (retrieval.refused) {
          writer.write({
            type: 'start',
            messageId: assistantMessageId,
          })
          writer.write({ type: 'start-step' })
          writer.write({
            type: 'data-status',
            data: {
              status: 'gate_refused',
              message: 'No confident match — the model was not called.',
            },
          })
          const textId = 'refusal-text'
          const text = refusalMessage(retrieval.reason ?? 'below_gate')
          writer.write({ type: 'text-start', id: textId })
          writer.write({ type: 'text-delta', id: textId, delta: text })
          writer.write({ type: 'text-end', id: textId })
          writer.write({ type: 'finish-step' })
          writer.write({ type: 'finish' })

          // The refusal is part of the thread: it is stored like any other
          // answer, so reloading the conversation shows it again.
          await persistAssistantMessage(
            supabase,
            userId,
            conversation.id,
            assistantMessageId,
            [{ type: 'text', text }],
            chatModel,
            [],
            Date.now() - startedAt,
          )

          await recordUsage(supabase, userId, {
            kind: 'chat',
            modelId: chatModel,
            latencyMs: Date.now() - startedAt,
            status: 'refused',
            conversationId: conversation.id,
          })
          return
        }

        writer.write({
          type: 'data-status',
          data: { status: 'answering', message: 'Writing the answer…' },
        })

        // The citations travel before the text: the UI can resolve every
        // `[n]` marker as soon as it appears.
        for (const citation of citations) {
          writer.write({ type: 'data-citation', data: citation })
        }

        // The rewritten brief never replaces the sources: the sources stay in
        // the prompt (they are what the citations point at), the brief is an
        // extra, condensed view of them.
        let brief: string | null = null
        const rewriteModelId =
          body.rewriteModel && rewriteModel !== chatModel ? rewriteModel : null
        if (rewriteModelId) {
          writer.write({
            type: 'data-status',
            data: { status: 'rewriting', message: 'Condensing the context…' },
          })
          const rewritten = await rewriteContext({
            model: rewriteModelId,
            question,
            context,
            signal: abortController.signal,
          })
          brief = rewritten.rewritten ? rewritten.text : null
        }

        // The history is everything before the question; the question itself
        // is sent with the grounded context.
        let lastUserIndex = -1
        for (let index = body.messages.length - 1; index >= 0; index -= 1) {
          if (body.messages[index]!.role === 'user') {
            lastUserIndex = index
            break
          }
        }
        const history = body.messages
          .slice(0, lastUserIndex)
          .map((message) => ({
            id: message.id ?? '',
            role: message.role,
            parts: message.parts,
          })) as UIMessage[]

        const promptBlocks = brief
          ? [
              ...context,
              {
                marker: 0,
                text: `<brief>\n${brief}\n</brief>`,
              },
            ]
          : context

        const result = streamText({
          model: google(chatModel),
          system: CHAT_SYSTEM_PROMPT,
          messages: [
            ...(await convertToModelMessages(history)),
            {
              role: 'user',
              content: buildUserPrompt(question, promptBlocks),
            },
          ],
          maxOutputTokens: 8_192,
          maxRetries: 2,
          abortSignal: abortController.signal,
          onError: ({ error }) => {
            console.error(
              '[chat] model error:',
              error instanceof Error ? error.message : String(error),
            )
          },
        })

        writer.merge(
          result.toUIMessageStream({
            sendReasoning: false,
            // The numbers of the call travel with the message: the chat
            // screen shows them in the context indicator. Never the prompt
            // and never the answer.
            messageMetadata: ({ part }) =>
              part.type === 'finish'
                ? {
                    usage: {
                      inputTokens: part.totalUsage.inputTokens,
                      outputTokens: part.totalUsage.outputTokens,
                      totalTokens: part.totalUsage.totalTokens,
                      reasoningTokens:
                        part.totalUsage.outputTokenDetails.reasoningTokens,
                    },
                    modelId: chatModel,
                  }
                : undefined,
          }),
        )

        // Persist once the answer is complete.
        let usage
        let answer: string
        try {
          usage = await result.usage
          answer = await result.text
        } catch (error) {
          // The model call failed (quota, rate limit, provider error): the
          // stream reports it to the browser and the usage event records
          // what happened — a failed call is still a call.
          const rateLimited = isRateLimited(error)
          writer.write({
            type: 'data-status',
            data: {
              status: rateLimited ? 'rate_limited' : 'error',
              message: isDailyQuotaExceeded(error)
                ? 'The free tier’s daily quota is used up — no answer was generated.'
                : rateLimited
                  ? 'The provider is rate limiting the requests — please try again.'
                  : 'The answer could not be generated.',
            },
          })
          await recordUsage(supabase, userId, {
            kind: 'chat',
            modelId: chatModel,
            latencyMs: Date.now() - startedAt,
            status: rateLimited ? 'rate_limited' : 'error',
            conversationId: conversation.id,
          })
          throw error
        }

        // Every `[n]` marker has to point at a source that was really
        // retrieved. A marker without a source is a hallucinated citation —
        // it is logged, never silently accepted (R1).
        const validation = validateCitations(answer, citations)
        if (!validation.valid) {
          console.warn(
            '[chat] the answer cites sources that were not retrieved:',
            validation.unknownMarkers,
          )
        }

        const parts: unknown[] = [
          { type: 'text', text: answer },
          ...citations.map((citation) => ({
            type: 'data-citation',
            data: citation,
          })),
        ]
        await persistAssistantMessage(
          supabase,
          userId,
          conversation.id,
          assistantMessageId,
          parts,
          chatModel,
          citations,
          Date.now() - startedAt,
        )
        await recordUsage(supabase, userId, {
          kind: 'chat',
          modelId: chatModel,
          inputTokens: usage.inputTokens ?? 0,
          outputTokens: usage.outputTokens ?? 0,
          latencyMs: Date.now() - startedAt,
          status: 'ok',
          conversationId: conversation.id,
        })
      },
    })

    await pipeUIMessageStreamToResponse({ response: res, stream })
  } catch (err) {
    next(err)
  }
})
