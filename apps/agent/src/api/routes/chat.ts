import { requestContext as httpContext } from '../http-telemetry'
import { noopTelemetry, type Telemetry } from '../../observability/telemetry'
import { observeChat } from '../../observability/chat-operation'
import { sql } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { publicError } from '../../services/guest/errors'
import { acquireSlot, limits } from '../../services/guest/limits'
import type { Binding, GuestOperation } from '../../runtime/runtime'
import { OpenAPIHono } from '@hono/zod-openapi'
import { HTTPException } from 'hono/http-exception'
import { createMiddleware } from 'hono/factory'
import * as spec from './context.routes'
import { filterWorkingMemoryToolEvents } from './working-memory-tool-events'
import { output, businessError, internalError } from '../openapi'
import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { handleChatStream, type ChatStreamHandlerParams } from '@mastra/ai-sdk'
import type { Mastra } from '@mastra/core/mastra'
import { syncObservationThreshold } from '../../mastra/memory/memory'
import type { Memory } from '@mastra/memory'
import {
  createUIMessageStreamResponse,
  type UIMessage,
  type UIMessageChunk,
} from 'ai'
import {
  DEFAULT_CONTEXT_USAGE_LIMIT,
  estimateContextTokens,
  getConversationTitlePreview,
} from '@feynman-learn-partner/contracts'
import type { ContextUsage } from '../../schemas/context'
import {
  ContextService,
  ContextUnavailableError,
} from '../../services/context/context-service'
import {
  LatestUserEditError,
  replaceLatestUserMessage,
} from '../../services/conversation/latest-user-edit'
import type { Owner } from '../../auth/identity'
import {
  ExecutionError,
  withExecutionFence,
  type executionFor,
} from '../../services/execution/execution'
import { MemoryError, memoryFor } from '../../services/conversation/memory'
import { RuntimeError, type BackendRuntime } from '../../runtime/runtime'
import { SettingsError } from '../../services/settings/settings'
import type { BackendPools } from '../../db/pools'

const requestSchema = z
  .object({
    messages: z
      .array(
        z
          .object({
            id: z.string(),
            role: z.enum(['system', 'user', 'assistant']),
            parts: z.array(z.record(z.string(), z.unknown())),
          })
          .passthrough(),
      )
      .min(1),
    memory: z
      .object({
        thread: z.string().min(1),
        options: z.record(z.string(), z.unknown()).optional(),
      })
      .strict(),
    disableSearch: z.literal(true).optional(),
    regenerate: z.literal(true).optional(),
    replaceFromMessageId: z.string().min(1).optional(),
  })
  .strict()
type Env = { Variables: { owner: Owner } }
export type ChatDeps = {
  telemetry?: Telemetry
  mastra: Mastra
  memory: Memory
  execution: ReturnType<typeof executionFor>
  runtime: BackendRuntime
  db: BackendPools['db']
}

class ChatError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

function parseWith<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value)
  if (!parsed.success) throw new ChatError(400, 'Invalid request')
  return parsed.data
}

async function parseJson(request: Request): Promise<unknown> {
  try {
    return await request.json()
  } catch {
    throw new ChatError(400, 'Invalid JSON body')
  }
}

function rejectClientIdentity(request: Request) {
  const url = new URL(request.url)
  if (url.searchParams.has('userId') || url.searchParams.has('resourceId'))
    throw new ChatError(400, 'Client identity is not accepted')
}

function firstUserText(
  messages: z.infer<typeof requestSchema>['messages'],
): string | null {
  for (const message of messages) {
    if (message.role !== 'user') continue
    const text = message.parts
      .filter(part => part.type === 'text' && typeof part.text === 'string')
      .map(part => part.text)
      .join('')
      .trim()
    if (text) return text
  }
  return null
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

function withLifecycle<T>(
  source: ReadableStream<T>,
  signal: AbortSignal,
  onFinally: () => Promise<void>,
  observer: ReturnType<typeof observeChat>,
): ReadableStream<T> {
  const reader = source.getReader()
  let finalized = false
  let cancellation: Promise<void> | undefined
  const finalize = async () => {
    if (finalized) return
    finalized = true
    signal.removeEventListener('abort', cancel)
    await onFinally()
  }
  const cancel = () => {
    observer.note({ outcome: signal.aborted ? 'interrupted' : 'cancelled' })
    cancellation ??= (async () => {
      try {
        await reader.cancel()
      } finally {
        await finalize()
      }
    })()
    void cancellation.catch(() => {})
    return cancellation
  }
  signal.addEventListener('abort', cancel, { once: true })
  if (signal.aborted) void cancel()
  return new ReadableStream<T>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (done) {
          await finalize()
          controller.close()
          return
        }
        controller.enqueue(value)
      } catch (error) {
        observer.note({ outcome: 'failed', code: 'stream' })
        await finalize()
        controller.error(error)
      }
    },
    async cancel() {
      await cancel()
    },
  })
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function tokenCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : undefined
}

function latestStepTokens(metadata: unknown): number | undefined {
  const steps = asRecord(metadata)?.steps
  if (!Array.isArray(steps)) return undefined
  const usage = asRecord(asRecord(steps.at(-1))?.usage)
  const input = tokenCount(usage?.inputTokens)
  const output = tokenCount(usage?.outputTokens)
  return input === undefined || output === undefined
    ? undefined
    : input + output
}

export function withAwaitedProactiveCompaction(
  stream: ReadableStream<UIMessageChunk>,
  options: {
    threshold: number
    shouldCompact: () => Promise<boolean>
    compact: () => Promise<void | {
      observed: boolean
      reflected: boolean
      usage: Pick<ContextUsage, 'messageTokens' | 'observationTokens'>
    }>
  },
): ReadableStream<UIMessageChunk> {
  let checked = false
  return stream.pipeThrough(
    new TransformStream<UIMessageChunk, UIMessageChunk>({
      async transform(chunk, controller) {
        if (checked || chunk.type !== 'finish') {
          controller.enqueue(chunk)
          return
        }
        checked = true
        const used = latestStepTokens(chunk.messageMetadata)
        if (
          used !== undefined &&
          options.threshold > 0 &&
          used >= options.threshold
        ) {
          try {
            const result =
              (await options.shouldCompact()) && (await options.compact())
            if (result && (result.observed || result.reflected)) {
              chunk = {
                ...chunk,
                messageMetadata: {
                  ...asRecord(chunk.messageMetadata),
                  contextEstimate: estimateContextTokens(result.usage),
                },
              }
            }
          } catch {
            // 主动整理失败时仍交付本轮回复和原始用量。
          }
        }
        controller.enqueue(chunk)
      },
    }),
  )
}

function errorResponse(error: unknown): Response {
  const issue = publicError(error)
  if (issue) return Response.json(issue.payload(), { status: issue.status })
  if (
    error instanceof ChatError &&
    error.message === 'message_already_accepted'
  )
    return Response.json(
      { error: error.message, code: error.message },
      { status: 409 },
    )
  if (
    error &&
    typeof error === 'object' &&
    'status' in error &&
    [401, 503].includes(Number(error.status))
  )
    return new Response(null, { status: Number(error.status) as 401 | 503 })
  if (
    error instanceof ChatError ||
    error instanceof MemoryError ||
    error instanceof RuntimeError ||
    error instanceof SettingsError ||
    error instanceof ExecutionError
  ) {
    return Response.json({ error: error.message }, { status: error.status })
  }
  if (error instanceof LatestUserEditError)
    return Response.json(
      { error: error.message, code: error.code },
      { status: 409 },
    )
  if (error instanceof ContextUnavailableError)
    return Response.json({ error: error.message }, { status: 503 })
  if (error instanceof SyntaxError || error instanceof z.ZodError)
    return Response.json({ error: 'Invalid request' }, { status: 400 })
  return Response.json({ error: 'Internal server error' }, { status: 500 })
}

export function chatFor(deps: ChatDeps) {
  const scoped = memoryFor(deps)
  const contextService = new ContextService(deps.memory)

  async function checkedBinding(
    owner: Owner,
    threadId: string,
    capability?: 'tools',
    preflight?: Binding,
  ) {
    const binding = await deps.runtime.bindModel(owner, threadId)
    if (
      !preflight ||
      preflight.modelEntryId !== binding.modelEntryId ||
      preflight.connectionId !== binding.connectionId ||
      preflight.reasoningLevel !== binding.reasoningLevel ||
      preflight.contextUsageLimit !== binding.contextUsageLimit
    ) {
      await deps.runtime.resolveModel(owner, binding, capability)
    }
    return binding
  }

  async function streamChat(owner: Owner, request: Request): Promise<Response> {
    const observer = observeChat(
      (deps.telemetry ?? noopTelemetry).beginOperation('chat.stream', {
        ...httpContext(request),
        actor: owner.kind,
      }),
    )
    try {
      return await startChat(owner, request, observer)
    } catch (error) {
      recordFailure(observer, error)
      observer.settle()
      throw error
    }
  }
  function recordFailure(
    observer: ReturnType<typeof observeChat>,
    error: unknown,
  ) {
    if (!observer.issue(publicError(error)?.payload()))
      observer.note(
        errorResponse(error).status < 500
          ? { outcome: 'rejected', code: 'validation' }
          : { outcome: 'failed', code: 'stream' },
      )
  }
  async function startChat(
    owner: Owner,
    request: Request,
    observer: ReturnType<typeof observeChat>,
  ) {
    rejectClientIdentity(request)
    const body = parseWith(requestSchema, await parseJson(request))
    const anonymous = owner.kind === 'anonymous'
    if (
      anonymous &&
      (body.memory.options ||
        body.messages.length !== 1 ||
        body.messages[0]?.role !== 'user' ||
        !body.messages[0].id ||
        body.messages[0].parts.some(
          p => p.type !== 'text' || typeof p.text !== 'string',
        ))
    )
      throw new ChatError(400, 'Invalid guest message')
    const thread = await scoped.ownedThread(owner, body.memory.thread)
    const preflight = await checkedBinding(owner, thread.id, 'tools')

    const ready = deferred<Response>()
    const completion = deferred<void>()
    const work = deps.execution.withExecution(
      owner,
      thread.id,
      async execution => {
        let lifecycleError: unknown
        let release: (() => void) | undefined
        let firstId: string | undefined
        const guest: GuestOperation | undefined = anonymous
          ? { first: [], disableSearch: !!body.disableSearch }
          : undefined
        try {
          await scoped.assertNoActiveKnowledgeRun(owner, thread.id)
          const binding = await checkedBinding(
            owner,
            thread.id,
            'tools',
            preflight,
          )
          if (guest) {
            const last = body.messages.at(-1)!
            if (!body.replaceFromMessageId && !body.regenerate) {
              const existing = await deps.db.execute(
                sql`select 1 from mastra.mastra_messages where thread_id=${thread.id} and "resourceId"=${owner.resourceId} and id=${last.id} limit 1`,
              )
              if (existing.rowCount)
                throw new ChatError(409, 'message_already_accepted')
            }
            if (
              !guest.disableSearch &&
              /^\s*(?:(?:请|麻烦)(?:你)?\s*)?(?:(?:帮我|帮忙)\s*)?(?:联网(?:查询|搜索|检索|查|搜|了解|找)|网上搜|搜索一下|web search\b)/i.test(
                firstUserText(body.messages) ?? '',
              )
            )
              await deps.runtime.usage.check(
                owner,
                'search',
                deps.runtime.searchUnits,
              )
            release = acquireSlot(
              'generation:' + owner.userId,
              limits.generation,
            )
            const initial = await deps.runtime.usage.reserve(
              owner,
              'model',
              1,
              randomUUID(),
            )
            firstId = initial.callId
            guest.first.push(initial)
          }
          const requestContext = deps.runtime.requestContext({
            guest,
            owner,
            binding,
            threadId: thread.id,
            generation: execution.generation,
          })
          const abortSignal = AbortSignal.any([
            request.signal,
            execution.signal,
          ])
          if (body.replaceFromMessageId) {
            const newMessage = body.messages.at(-1)
            if (!newMessage || newMessage.role !== 'user')
              throw new ChatError(400, 'Edited message must be a user message')
            await withExecutionFence(execution, () =>
              replaceLatestUserMessage({
                memory: deps.memory,
                resourceId: owner.resourceId,
                threadId: thread.id,
                replaceFromMessageId: body.replaceFromMessageId!,
                newMessage: newMessage as unknown as UIMessage,
                requestContext,
              }),
            )
          }

          await withExecutionFence(execution, () =>
            syncObservationThreshold(
              deps.memory,
              thread.id,
              owner.resourceId,
              binding.contextUsageLimit,
              abortSignal,
            ),
          )
          if (
            !thread.title &&
            thread.metadata?.titleSource !== 'manual' &&
            !thread.metadata?.fallbackTitle
          ) {
            const preview = getConversationTitlePreview(
              firstUserText(body.messages) ?? '',
            )
            if (preview) {
              await withExecutionFence(execution, () =>
                deps.memory.updateThread({
                  id: thread.id,
                  metadata: {
                    fallbackTitle: preview,
                  },
                }),
              )
            }
          }

          const providerOptions =
            await deps.runtime.reasoningProviderOptions(requestContext)
          const steps: Array<{ usage: unknown; modelId?: string }> = []
          observer.generation()
          const stream = await handleChatStream({
            mastra: deps.mastra,
            agentId: 'personalAssistant',
            version: 'v7',
            sendReasoning: true,
            params: {
              ...(guest && {
                maxSteps: 6,
                maxRetries: 1,
                ...(guest.disableSearch && { activeTools: [] }),
              }),
              messages:
                body.messages as unknown as ChatStreamHandlerParams['messages'],
              requestContext,
              abortSignal,
              memory: {
                thread: thread.id,
                resource: owner.resourceId,
                options: { ...body.memory.options },
              },
              ...(providerOptions
                ? {
                    providerOptions: providerOptions as NonNullable<
                      ChatStreamHandlerParams['providerOptions']
                    >,
                  }
                : {}),
            },
            messageMetadata: ({ part }) => {
              if (part.type === 'start')
                return { createdAt: new Date().toISOString() }
              if (part.type === 'finish-step') {
                steps.push({
                  usage: part.usage,
                  ...(part.response.modelId
                    ? { modelId: part.response.modelId }
                    : {}),
                })
                return undefined
              }
              if (part.type === 'finish')
                return { usage: part.totalUsage, steps: [...steps] }
              return undefined
            },
            onError: error => {
              if (
                !observer.issue(
                  guest?.blocked?.payload() ?? publicError(error)?.payload(),
                )
              )
                observer.note(
                  abortSignal.aborted
                    ? { outcome: 'interrupted' }
                    : { outcome: 'failed', code: 'stream' },
                )
              return 'Chat generation failed'
            },
          })
          let sentIssue = false
          const visibleStream = filterWorkingMemoryToolEvents(
            stream,
          ).pipeThrough(
            new TransformStream<UIMessageChunk, UIMessageChunk>({
              transform(chunk, controller) {
                if (guest?.blocked) {
                  observer.issue(guest.blocked.payload())
                  if (!sentIssue)
                    controller.enqueue({
                      type: 'data-public-service',
                      data: guest.blocked.payload(),
                      transient: true,
                    })
                  sentIssue = true
                  if (chunk.type !== 'finish') return
                }
                if (chunk.type === 'error')
                  observer.note({ outcome: 'failed', code: 'stream' })
                if (chunk.type === 'text-delta' && chunk.delta.trim())
                  observer.firstText()
                if (chunk.type === 'data-public-service')
                  observer.issue(chunk.data)
                controller.enqueue(chunk)
              },
              flush(controller) {
                if (guest?.blocked) observer.issue(guest.blocked.payload())
                if (!sentIssue && guest?.blocked)
                  controller.enqueue({
                    type: 'data-public-service',
                    data: guest.blocked.payload(),
                    transient: true,
                  })
              },
            }),
          )
          const compacted = withAwaitedProactiveCompaction(visibleStream, {
            threshold: binding.contextUsageLimit ?? DEFAULT_CONTEXT_USAGE_LIMIT,
            shouldCompact: async () => {
              const usage = await contextService.usage(
                owner.resourceId,
                thread.id,
              )
              return !usage.isCompacting && usage.canCompact
            },
            compact: () =>
              withExecutionFence(execution, () =>
                contextService.compact(
                  owner.resourceId,
                  thread.id,
                  requestContext,
                ),
              ),
          })
          const response = createUIMessageStreamResponse({
            stream: withLifecycle(
              compacted,
              abortSignal,
              async () => {
                try {
                  await withExecutionFence(execution, () =>
                    deps.memory.settled({
                      threadId: thread.id,
                      resourceId: owner.resourceId,
                    }),
                  )
                } catch (error) {
                  observer.note({ outcome: 'failed', code: 'memory' })
                  lifecycleError = error
                } finally {
                  completion.resolve()
                }
              },
              observer,
            ),
          })
          ready.resolve(response)
          await completion.promise
          if (lifecycleError) throw lifecycleError
          return response
        } catch (error) {
          ready.reject(error)
          completion.resolve()
          throw error
        } finally {
          release?.()
          if (firstId && guest?.first.length)
            await deps.runtime.usage.settle(firstId, 0)
        }
      },
    )
    void work.then(
      () => observer.settle(),
      error => {
        recordFailure(observer, error)
        observer.settle()
        ready.reject(error)
      },
    )
    return ready.promise
  }

  async function contextUsage(owner: Owner, threadId: string) {
    await scoped.ownedThread(owner, threadId)
    return contextService.usage(owner.resourceId, threadId)
  }

  async function compactContext(
    owner: Owner,
    body: z.output<typeof spec.compactSchema>,
  ) {
    await scoped.ownedThread(owner, body.threadId)
    const preflight = await checkedBinding(owner, body.threadId)
    return deps.execution.withExecution(
      owner,
      body.threadId,
      async execution => {
        const binding = await checkedBinding(
          owner,
          body.threadId,
          undefined,
          preflight,
        )
        await withExecutionFence(execution, () =>
          syncObservationThreshold(
            deps.memory,
            body.threadId,
            owner.resourceId,
            binding.contextUsageLimit,
            execution.signal,
          ),
        )
        const requestContext = deps.runtime.requestContext({
          owner,
          binding,
          threadId: body.threadId,
          generation: execution.generation,
        })
        return withExecutionFence(execution, () =>
          contextService.compact(
            owner.resourceId,
            body.threadId,
            requestContext,
          ),
        )
      },
    )
  }

  async function welcomeSuggestions(
    owner: Owner,
    body: z.output<typeof spec.suggestionsSchema>,
    signal: AbortSignal,
  ) {
    if (body.threadId) await scoped.ownedThread(owner, body.threadId)
    const threadId = body.threadId ?? `welcome-suggestions:${owner.userId}`
    const binding = await deps.runtime.bindModel(owner, threadId)
    await deps.runtime.resolveModel(owner, binding)
    return deps.execution.withExecution(owner, threadId, async execution => {
      const requestContext = deps.runtime.requestContext({
        owner,
        binding,
        threadId,
        generation: execution.generation,
      })
      const suggestions = await deps.runtime.generateSuggestions(
        requestContext,
        AbortSignal.any([signal, execution.signal, AbortSignal.timeout(10000)]),
      )
      return { suggestions }
    })
  }

  return { streamChat, contextUsage, compactContext, welcomeSuggestions }
}

export type BackendChat = ReturnType<typeof chatFor>

export function mountChat(
  app: Hono,
  requireOwner: (headers: Headers) => Promise<Owner>,
  deps: ChatDeps,
) {
  const chat = chatFor(deps)
  const routes = new Hono<Env>()
  const handler =
    (operation: (c: Context<Env>, owner: Owner) => Promise<Response>) =>
    async (c: Context<Env>) => {
      try {
        const owner = await requireOwner(c.req.raw.headers)
        return await operation(c, owner)
      } catch (error) {
        return errorResponse(error)
      }
    }
  routes.post(
    '/chat/:agentId',
    handler(async (c, owner) => {
      if (c.req.param('agentId') !== 'personalAssistant')
        return c.body(null, 404)
      return chat.streamChat(owner, c.req.raw)
    }),
  )
  app.route('/', routes)
  app.route('/', contextRoutes(requireOwner, chat))
}

export function contextRoutes(
  requireOwner: (headers: Headers) => Promise<Owner>,
  chat: BackendChat,
) {
  const routes = new OpenAPIHono<Env>({
    defaultHook: (result, c) => {
      if (!result.success)
        return c.json(
          {
            error:
              result.target === 'query'
                ? 'threadId is required'
                : 'Invalid request',
          },
          400,
        )
    },
  })
  const identify = createMiddleware<Env>(async (c, next) => {
    c.set('owner', await requireOwner(c.req.raw.headers))
    rejectClientIdentity(c.req.raw)
    await next()
  })
  routes.use('/context/*', identify)
  routes.use('/suggestions/*', identify)
  routes.onError((error, c) => {
    if (publicError(error)) return errorResponse(error)
    if (error instanceof HTTPException && error.status === 400)
      return c.json({ error: 'Invalid JSON body' }, 400)
    if (
      error instanceof ChatError ||
      error instanceof MemoryError ||
      error instanceof RuntimeError ||
      error instanceof SettingsError ||
      error instanceof ExecutionError
    ) {
      if (error.status === 401 || error.status === 503)
        return c.body(null, error.status)
      return businessError(c, spec, error.status, { error: error.message })
    }
    if (error instanceof ContextUnavailableError) return c.body(null, 503)
    return internalError(c)
  })
  return routes
    .openapi(spec.contextUsage, async c =>
      c.json(
        output(
          spec.contextUsage,
          await chat.contextUsage(
            c.get('owner'),
            c.req.valid('query').threadId,
          ),
        ),
        200,
      ),
    )
    .openapi(spec.compactContext, async c =>
      c.json(
        output(
          spec.compactContext,
          await chat.compactContext(c.get('owner'), c.req.valid('json')),
        ),
        200,
      ),
    )
    .openapi(spec.welcomeSuggestions, async c =>
      c.json(
        output(
          spec.welcomeSuggestions,
          await chat.welcomeSuggestions(
            c.get('owner'),
            c.req.valid('json'),
            c.req.raw.signal,
          ),
        ),
        200,
      ),
    )
}
