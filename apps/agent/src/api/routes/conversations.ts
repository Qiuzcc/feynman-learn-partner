import { sidebarFor } from '../../services/conversation/sidebar'
import { organizationFor } from '../../services/conversation/organization'
import { randomUUID } from 'node:crypto'
import type { Hono, Context } from 'hono'
import { OpenAPIHono } from '@hono/zod-openapi'
import { HTTPException } from 'hono/http-exception'
import { output, statusOutput, businessError } from '../openapi'
import * as spec from './conversations.routes'
import type {
  ConversationMessagesPage,
  ForkConversationResponse,
} from '../../schemas/conversations'
import { toAISdkMessages } from '@mastra/ai-sdk/ui'
import type { MastraDBMessage } from '@mastra/core/agent'
import type { StorageThreadType } from '@mastra/core/memory'
import { syncObservationThreshold } from '../../mastra/memory/memory'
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

import { toDTO } from '../../services/conversation/conversation-dto'
type Env = {
  Variables: {
    owner: Owner
    checkThread: (id: string) => Promise<void>
    thread: StorageThreadType
  }
}
type ConversationDeps = MemoryDeps & {
  db: BackendPools['db']
  runtime: BackendRuntime
}

function rejectClientIdentity(c: Context) {
  if (
    c.req.query('userId') !== undefined ||
    c.req.query('resourceId') !== undefined
  )
    throw new MemoryError(400, 'Client identity is not accepted')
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
): Promise<ConversationMessagesPage['messages']> {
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

import { publicError } from '../../services/guest/errors'
function errorResponse(c: Context, error: unknown): Response {
  const issue = publicError(error)
  if (issue) return Response.json(issue.payload(), { status: issue.status })
  if (error instanceof ObservationalMemoryRebuildError)
    return businessError(c, spec, 500, {
      error: error.message,
      code: error.code,
    })
  if (
    error instanceof MemoryError ||
    error instanceof ExecutionError ||
    error instanceof RuntimeError
  )
    return businessError(c, spec, error.status, { error: error.message })
  if (error instanceof HTTPException && error.status === 400)
    return c.json({ error: 'Invalid JSON body' }, 400)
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
  app.route('/', conversationRoutes(requireOwner, deps))
}
export function conversationRoutes(
  requireOwner: (headers: Headers) => Promise<Owner>,
  deps: ConversationDeps,
) {
  const scoped = memoryFor(deps)
  const sidebar = sidebarFor(deps.db)
  const organization = organizationFor(deps)
  const routes = new OpenAPIHono<Env>({
    defaultHook: (result, c) => {
      if (!result.success) return c.json({ error: 'Invalid request' }, 400)
    },
  })
  routes.use('/conversations/*', async (c, next) => {
    const owner = await requireOwner(c.req.raw.headers)
    rejectClientIdentity(c)
    c.set('owner', owner)
    c.set('checkThread', async id => {
      c.set('thread', await scoped.ownedThread(owner, id))
    })
    await next()
  })
  routes.onError((error, c) => errorResponse(c, error))
  return routes
    .openapi(spec.conversationSidebar, async c => {
      const owner = c.get('owner')
      return c.json(
        statusOutput(
          spec.conversationSidebar,
          200,
          await sidebar.snapshot(owner),
        ),
        200,
      )
    })
    .openapi(spec.sidebarThreads, async c => {
      const owner = c.get('owner')
      return c.json(
        statusOutput(
          spec.sidebarThreads,
          200,
          await sidebar.page(owner, c.req.valid('query')),
        ),
        200,
      )
    })
    .openapi(spec.sidebarThread, async c => {
      const owner = c.get('owner')
      return c.json(
        statusOutput(
          spec.sidebarThread,
          200,
          await sidebar.one(owner, c.req.valid('param').threadId),
        ),
        200,
      )
    })
    .openapi(spec.organizeThread, async c => {
      const owner = c.get('owner')
      return c.json(
        statusOutput(
          spec.organizeThread,
          200,
          await organization.organize(
            owner,
            c.req.valid('param').threadId,
            c.req.valid('json'),
          ),
        ),
        200,
      )
    })
    .openapi(spec.createFolder, async c => {
      const owner = c.get('owner')
      return c.json(
        statusOutput(
          spec.createFolder,
          201,
          await organization.createFolder(owner, c.req.valid('json').name),
        ),
        201,
      )
    })
    .openapi(spec.renameFolder, async c => {
      const owner = c.get('owner')
      return c.json(
        statusOutput(
          spec.renameFolder,
          200,
          await organization.renameFolder(
            owner,
            c.req.valid('param').folderId,
            c.req.valid('json').name,
          ),
        ),
        200,
      )
    })
    .openapi(spec.removeFolder, async c => {
      const owner = c.get('owner')
      await organization.removeFolder(owner, c.req.valid('param').folderId)
      return c.body(null, 204)
    })
    .openapi(spec.listConversations, async c => {
      const owner = c.get('owner')
      const { threads } = await deps.memory.listThreads({
        filter: { resourceId: owner.resourceId },
        perPage: false,
        orderBy: { field: 'updatedAt', direction: 'DESC' },
      })
      return c.json(
        output(spec.listConversations, {
          conversations: threads
            .filter(item => item.resourceId === owner.resourceId)
            .sort(
              (left, right) =>
                new Date(right.updatedAt).getTime() -
                new Date(left.updatedAt).getTime(),
            )
            .map(toDTO),
        }),
        200,
      )
    })
    .openapi(spec.createConversation, async c => {
      const owner = c.get('owner')
      const body = c.req.valid('json')
      const id = randomUUID()
      if (owner.kind === 'anonymous')
        await deps.runtime.usage.check(owner, 'model')
      const input = body.modelConfig
        ? {
            modelEntryId: body.modelConfig.modelEntryId,
            ...(body.modelConfig.reasoningLevel !== undefined
              ? { reasoningLevel: body.modelConfig.reasoningLevel }
              : {}),
            autoChatBudget: owner.kind !== 'anonymous',
            contextUsageLimit: body.modelConfig.contextUsageLimit ?? null,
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
      return c.json(
        statusOutput(spec.createConversation, 201, {
          conversation: toDTO(conversation),
        }),
        201,
      )
    })
    .openapi(spec.getConversation, async c => {
      return c.json(
        output(spec.getConversation, {
          conversation: toDTO(
            await scoped.ownedThread(
              c.get('owner'),
              c.req.valid('param').threadId,
            ),
          ),
        }),
        200,
      )
    })
    .openapi(spec.messages, async c => {
      const owner = c.get('owner')
      const id = c.req.valid('param').threadId
      const query = c.req.valid('query')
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
      return c.json(output(spec.messages, page), 200)
    })
    .openapi(spec.fork, async c => {
      const owner = c.get('owner')
      const id = c.req.valid('param').threadId
      const body = c.req.valid('json')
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
        const branch = cloned
        await deps.execution.withExecution(
          owner,
          branch.thread.id,
          async execution => {
            const threadId = branch.thread.id
            const binding = await deps.runtime.bindModel(owner, threadId)
            const requestContext = deps.runtime.requestContext({
              owner,
              binding,
              threadId,
              generation: execution.generation,
            })
            await withExecutionFence(execution, async () => {
              await rebuildClonedThreadObservationalMemory({
                memory: deps.memory,
                threadId,
                resourceId: owner.resourceId,
                messages: branch.clonedMessages,
                requestContext,
              })
              await syncObservationThreshold(
                deps.memory,
                threadId,
                owner.resourceId,
                binding.contextUsageLimit,
                execution.signal,
              )
            })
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
        return c.json(output(spec.fork, response), 200)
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
    })
    .openapi(spec.updateModel, async c => {
      const owner = c.get('owner')
      const id = c.req.valid('param').threadId
      const body = c.req.valid('json')
      const autoChatBudget =
        owner.kind !== 'anonymous' && body.contextUsageLimit === undefined
      const candidate = await deps.runtime.bindModel(
        owner,
        id,
        body.modelEntryId,
        {
          ...(body.reasoningLevel !== undefined
            ? { reasoningLevel: body.reasoningLevel }
            : {}),
          autoChatBudget,
          contextUsageLimit: body.contextUsageLimit ?? null,
        },
      )
      const updated = await deps.execution.withExecution(
        owner,
        id,
        async () => {
          const thread = await scoped.ownedThread(owner, id)
          // 只改思考强度时沿用锁内最新预算，包括旧会话显式的 null。
          const previous = thread.metadata?.runtimeConfig as Binding | undefined
          const runtimeConfig =
            autoChatBudget && previous?.modelEntryId === candidate.modelEntryId
              ? { ...candidate, contextUsageLimit: previous.contextUsageLimit }
              : candidate
          return deps.memory.updateThread({
            id: thread.id,
            metadata: { ...thread.metadata, runtimeConfig },
            memoryConfig: deps.memory.getMergedThreadConfig(),
          })
        },
      )
      return c.json(
        output(spec.updateModel, { conversation: toDTO(updated) }),
        200,
      )
    })
    .openapi(spec.rename, async c => {
      const owner = c.get('owner')
      const thread = c.get('thread')
      const body = c.req.valid('json')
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
      return c.json(output(spec.rename, { conversation: toDTO(updated) }), 200)
    })
    .openapi(spec.deleteConversation, async c => {
      const owner = c.get('owner')
      const id = c.req.valid('param').threadId
      await scoped.ownedThread(owner, id)
      await scoped.assertDeletable(owner, id)
      await deps.execution.withExecution(owner, id, async () => {
        await scoped.ownedThread(owner, id)
        await scoped.assertDeletable(owner, id)
        await deps.memory.deleteThread(id)
        await organization.forget(owner, id)
      })
      return c.body(null, 204)
    })
}
