import { randomUUID } from 'node:crypto'
import { Hono, type Context } from 'hono'
import { z } from 'zod'
import {
  CONTEXT_LIMIT_TIERS,
  REASONING_LEVELS,
} from '@feynman-learn-partner/contracts'
import type {
  ConversationDTO,
  ConversationMessagesPage,
  ForkConversationResponse,
} from '@feynman-learn-partner/contracts'
import { toAISdkMessages } from '@mastra/ai-sdk/ui'
import type { MastraDBMessage } from '@mastra/core/agent'
import type { StorageThreadType } from '@mastra/core/memory'
import {
  rebuildClonedThreadObservationalMemory,
  ObservationalMemoryRebuildError,
} from '../../mastra/memory/observational-memory-maintenance'
import {
  ExecutionError,
  withExecutionFence,
} from '../../services/execution/execution'
import {
  MemoryError,
  memoryFor,
  type MemoryDeps,
} from '../../services/conversation/memory'
import {
  RuntimeError,
  type BackendRuntime,
  type Binding,
} from '../../runtime/runtime'
import type { BackendPools } from '../../db/pools'
import type { Owner } from '../../auth/identity'

const DEFAULT_CONTEXT_USAGE_LIMIT = 200000
const NEW_CONVERSATION_TITLE = '新会话'
const modelConfigSchema = z
  .object({
    modelEntryId: z.string().min(1),
    reasoningLevel: z.enum(REASONING_LEVELS).optional(),
    contextUsageLimit: z.literal(CONTEXT_LIMIT_TIERS).nullable(),
  })
  .strict()
const createSchema = z
  .object({ modelConfig: modelConfigSchema.optional() })
  .strict()
const renameSchema = z.object({ title: z.string() }).strict()
const forkSchema = z.object({ messageId: z.string().min(1) }).strict()
const messagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  before: z
    .string()
    .refine(
      value => !Number.isNaN(Date.parse(value)),
      'before must be an ISO timestamp',
    )
    .optional(),
})

type Env = { Variables: { owner: Owner } }
type ConversationDeps = MemoryDeps & {
  db: BackendPools['db']
  runtime: BackendRuntime
}

function parseWith<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value)
  if (!parsed.success) throw new MemoryError(400, 'Invalid request')
  return parsed.data
}

async function parseJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json()
  } catch {
    throw new MemoryError(400, 'Invalid JSON body')
  }
}

function rejectClientIdentity(c: Context) {
  if (
    c.req.query('userId') !== undefined ||
    c.req.query('resourceId') !== undefined
  )
    throw new MemoryError(400, 'Client identity is not accepted')
}

function toDTO(thread: StorageThreadType): ConversationDTO {
  const fallbackTitle =
    typeof thread.metadata?.fallbackTitle === 'string'
      ? thread.metadata.fallbackTitle
      : ''
  const titleKind =
    thread.metadata?.titleSource === 'manual'
      ? 'manual'
      : thread.title
        ? 'generated'
        : fallbackTitle
          ? 'preview'
          : 'none'
  const title =
    titleKind === 'manual' || titleKind === 'generated'
      ? (thread.title ?? NEW_CONVERSATION_TITLE)
      : titleKind === 'preview'
        ? fallbackTitle
        : NEW_CONVERSATION_TITLE
  const runtimeConfig = thread.metadata?.runtimeConfig as Binding | undefined
  return {
    id: thread.id,
    resourceId: thread.resourceId,
    title,
    titleKind,
    contextUsageLimit:
      runtimeConfig?.contextUsageLimit ?? DEFAULT_CONTEXT_USAGE_LIMIT,
    modelConfig: runtimeConfig
      ? {
          modelEntryId: runtimeConfig.modelEntryId,
          reasoningLevel: runtimeConfig.reasoningLevel ?? null,
          contextUsageLimit: runtimeConfig.contextUsageLimit,
        }
      : null,
    createdAt: new Date(thread.createdAt).toISOString(),
    updatedAt: new Date(thread.updatedAt).toISOString(),
  }
}

export async function historyMessages(
  ordered: MastraDBMessage[],
  readObservation?: () => Promise<
    | {
        observedMessageIds?: string[]
        lastObservedAt?: Date
      }
    | null
    | undefined
  >,
) {
  const latest = ordered.at(-1)
  let invalidate = false
  if (
    readObservation &&
    latest?.role === 'assistant' &&
    latest.content.metadata?.steps
  ) {
    // 仅检查最新页的压缩边界。读取失败时退回估算，不阻塞历史展示。
    const record = await readObservation().catch(() => undefined)
    invalidate =
      record === undefined ||
      Boolean(
        record?.observedMessageIds?.includes(latest.id) ||
        (record?.lastObservedAt && latest.createdAt <= record.lastObservedAt),
      )
  }

  const createdAtById = new Map(
    ordered.map(message => [message.id, message.createdAt.toISOString()]),
  )
  return toAISdkMessages(ordered, { version: 'v7' }).map(message => {
    const metadata: Record<string, unknown> = {
      ...(message.metadata as Record<string, unknown> | undefined),
      createdAt: createdAtById.get(message.id),
    }
    if (invalidate && message.id === latest?.id) delete metadata.steps
    return { ...message, metadata }
  })
}

function errorResponse(c: Context, error: unknown): Response {
  if (error instanceof ObservationalMemoryRebuildError)
    return c.json({ error: error.message, code: error.code }, 500)
  if (
    error instanceof MemoryError ||
    error instanceof ExecutionError ||
    error instanceof RuntimeError
  )
    return c.json({ error: error.message }, error.status as 400)
  if (error instanceof SyntaxError || error instanceof z.ZodError)
    return c.json({ error: 'Invalid request' }, 400)
  if (
    error &&
    typeof error === 'object' &&
    'status' in error &&
    [401, 503].includes(Number(error.status))
  )
    return c.body(null, Number(error.status) as 401 | 503)
  return c.json({ error: 'Internal server error' }, 500)
}

export function mountConversations(
  app: Hono,
  requireOwner: (headers: Headers) => Promise<Owner>,
  deps: ConversationDeps,
) {
  const scoped = memoryFor(deps)
  const routes = new Hono<Env>()
  routes.use('*', async (c, next) => {
    try {
      c.set('owner', await requireOwner(c.req.raw.headers))
      await next()
    } catch (error) {
      if (
        error &&
        typeof error === 'object' &&
        'status' in error &&
        [401, 503].includes(Number(error.status))
      )
        return c.body(null, Number(error.status) as 401 | 503)
      return c.body(null, 503)
    }
  })
  const handler =
    (operation: (c: Context<Env>) => Promise<Response>) =>
    async (c: Context<Env>) => {
      try {
        return await operation(c)
      } catch (error) {
        return errorResponse(c, error)
      }
    }
  const threadId = (c: Context) => c.req.param('threadId') ?? ''

  routes.get(
    '/',
    handler(async c => {
      rejectClientIdentity(c)
      const owner = c.get('owner')
      const { threads } = await deps.memory.listThreads({
        filter: { resourceId: owner.resourceId },
        perPage: false,
        orderBy: { field: 'updatedAt', direction: 'DESC' },
      })
      return c.json({
        conversations: threads
          .filter(item => item.resourceId === owner.resourceId)
          .sort(
            (left, right) =>
              new Date(right.updatedAt).getTime() -
              new Date(left.updatedAt).getTime(),
          )
          .map(toDTO),
      })
    }),
  )
  routes.post(
    '/',
    handler(async c => {
      rejectClientIdentity(c)
      const owner = c.get('owner')
      const body = parseWith(createSchema, await parseJson(c))
      const id = randomUUID()
      const input = body.modelConfig
        ? {
            modelEntryId: body.modelConfig.modelEntryId,
            ...(body.modelConfig.reasoningLevel !== undefined
              ? { reasoningLevel: body.modelConfig.reasoningLevel }
              : {}),
            contextUsageLimit: body.modelConfig.contextUsageLimit,
          }
        : undefined
      const runtimeConfig = await deps.runtime.bindModel(
        owner,
        id,
        input?.modelEntryId,
        input,
      )
      const conversation = await deps.memory.createThread({
        threadId: id,
        resourceId: owner.resourceId,
        metadata: { titleSource: 'auto', runtimeConfig },
      })
      return c.json({ conversation: toDTO(conversation) }, 201)
    }),
  )
  routes.get(
    '/:threadId',
    handler(async c => {
      rejectClientIdentity(c)
      return c.json({
        conversation: toDTO(
          await scoped.ownedThread(c.get('owner'), threadId(c)),
        ),
      })
    }),
  )
  routes.get(
    '/:threadId/messages',
    handler(async c => {
      rejectClientIdentity(c)
      const owner = c.get('owner')
      const id = threadId(c)
      await scoped.ownedThread(owner, id)
      const query = parseWith(messagesQuerySchema, {
        limit: c.req.query('limit'),
        before: c.req.query('before'),
      })
      const limit = query.limit ?? 50
      const { messages, hasMore } = await deps.memory.recall({
        threadId: id,
        perPage: limit,
        page: 0,
        orderBy: { field: 'createdAt', direction: 'DESC' },
        ...(query.before
          ? {
              filter: {
                dateRange: { end: new Date(query.before), endExclusive: true },
              },
            }
          : {}),
        includeTotal: false,
      })
      const ordered = [...messages].sort(
        (left, right) => left.createdAt.getTime() - right.createdAt.getTime(),
      )
      const oldest = ordered[0]
      const page: ConversationMessagesPage = {
        messages: await historyMessages(
          ordered,
          query.before
            ? undefined
            : async () =>
                (await deps.memory.omEngine)?.getRecord(id, owner.resourceId) ??
                null,
        ),
        hasMore,
        nextCursor: hasMore && oldest ? oldest.createdAt.toISOString() : null,
      }
      return c.json(page)
    }),
  )
  routes.post(
    '/:threadId/forks',
    handler(async c => {
      rejectClientIdentity(c)
      const owner = c.get('owner')
      const id = threadId(c)
      const body = parseWith(forkSchema, await parseJson(c))
      let cloned:
        Awaited<ReturnType<typeof deps.memory.cloneThread>> | undefined
      try {
        cloned = await deps.execution.withExecution(owner, id, async () => {
          const lockedSource = await scoped.ownedThread(owner, id)
          const { messages } = await deps.memory.recall({
            threadId: id,
            perPage: false,
            page: 0,
            orderBy: { field: 'createdAt', direction: 'ASC' },
            includeTotal: false,
          })
          const ordered = [...messages].sort(
            (left, right) =>
              left.createdAt.getTime() - right.createdAt.getTime() ||
              left.id.localeCompare(right.id),
          )
          const forkIndex = ordered.findIndex(
            message => message.id === body.messageId,
          )
          if (forkIndex < 0 || ordered[forkIndex]?.role !== 'assistant')
            throw new MemoryError(404, 'Message not found')
          return deps.memory.cloneThread({
            sourceThreadId: lockedSource.id,
            title: `${toDTO(lockedSource).title}（分支）`,
            metadata: {
              runtimeConfig: lockedSource.metadata?.runtimeConfig,
              titleSource: lockedSource.metadata?.titleSource ?? 'auto',
              forkedFromMessageId: body.messageId,
            },
            options: {
              messageFilter: {
                messageIds: ordered
                  .slice(0, forkIndex + 1)
                  .map(message => message.id),
              },
            },
          })
        })
        await deps.execution.withExecution(
          owner,
          cloned.thread.id,
          async execution => {
            const binding = await deps.runtime.bindModel(
              owner,
              cloned!.thread.id,
            )
            const requestContext = deps.runtime.requestContext({
              owner,
              binding,
              threadId: cloned!.thread.id,
              generation: execution.generation,
            })
            await withExecutionFence(execution, () =>
              rebuildClonedThreadObservationalMemory({
                memory: deps.memory,
                threadId: cloned!.thread.id,
                resourceId: cloned!.thread.resourceId,
                messages: cloned!.clonedMessages,
                requestContext,
              }),
            )
          },
        )
        const clonedMessages = [...cloned.clonedMessages].sort(
          (left, right) =>
            left.createdAt.getTime() - right.createdAt.getTime() ||
            left.id.localeCompare(right.id),
        )
        const { thread } = cloned
        const response: ForkConversationResponse = {
          conversation: toDTO(thread),
          messages: await historyMessages(
            clonedMessages,
            async () =>
              (await deps.memory.omEngine)?.getRecord(
                thread.id,
                owner.resourceId,
              ) ?? null,
          ),
        }
        return c.json(response)
      } catch (error) {
        if (cloned) {
          try {
            await deps.execution.withExecution(
              owner,
              cloned.thread.id,
              async () => deps.memory.deleteThread(cloned!.thread.id),
            )
          } catch {}
        }
        throw error
      }
    }),
  )
  routes.put(
    '/:threadId/model-config',
    handler(async c => {
      rejectClientIdentity(c)
      const owner = c.get('owner')
      const id = threadId(c)
      await scoped.ownedThread(owner, id)
      const body = parseWith(modelConfigSchema, await parseJson(c))
      const runtimeConfig = await deps.runtime.bindModel(
        owner,
        id,
        body.modelEntryId,
        {
          ...(body.reasoningLevel !== undefined
            ? { reasoningLevel: body.reasoningLevel }
            : {}),
          contextUsageLimit: body.contextUsageLimit,
        },
      )
      const updated = await deps.execution.withExecution(
        owner,
        id,
        async () => {
          const thread = await scoped.ownedThread(owner, id)
          return deps.memory.updateThread({
            id: thread.id,
            metadata: { ...thread.metadata, runtimeConfig },
            memoryConfig: deps.memory.getMergedThreadConfig(),
          })
        },
      )
      return c.json({ conversation: toDTO(updated) })
    }),
  )
  routes.patch(
    '/:threadId',
    handler(async c => {
      rejectClientIdentity(c)
      const owner = c.get('owner')
      const thread = await scoped.ownedThread(owner, threadId(c))
      const body = parseWith(renameSchema, await parseJson(c))
      const normalized = body.title.trim()
      const length = Array.from(normalized).length
      if (length < 1 || length > 80)
        throw new MemoryError(400, 'Title must contain 1-80 characters')
      const updated = await deps.memory.updateThread({
        id: thread.id,
        title: normalized,
        metadata: {
          ...thread.metadata,
          titleSource: 'manual',
          titlePinned: true,
          fallbackTitle: undefined,
        },
      })
      return c.json({ conversation: toDTO(updated) })
    }),
  )
  routes.delete(
    '/:threadId',
    handler(async c => {
      rejectClientIdentity(c)
      const owner = c.get('owner')
      const id = threadId(c)
      await scoped.ownedThread(owner, id)
      await scoped.assertDeletable(owner, id)
      await deps.execution.withExecution(owner, id, async () => {
        await scoped.ownedThread(owner, id)
        await scoped.assertDeletable(owner, id)
        await deps.memory.deleteThread(id)
      })
      return c.body(null, 204)
    }),
  )
  app.route('/conversations', routes)
}
