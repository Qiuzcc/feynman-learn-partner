import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import {
  setRunFenceContext,
  type RunFence,
  type RunFenceScope,
  type WorkflowsStorage,
  type MemoryStorage,
} from '@mastra/core/storage'
import { threadExecutions } from '../../db/schema'
import type { BackendPools } from '../../db/pools'

export type Execution = {
  threadId: string
  generation: number
  signal: AbortSignal
  fence: RunFence
}
export type ExecutionOptions = { leaseMs?: number; renewIntervalMs?: number }
type Tx = Parameters<Parameters<BackendPools['db']['transaction']>[0]>[0]
type Workflows = WorkflowsStorage
type Memory = MemoryStorage
export class ExecutionError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

const fenceScopes = new AsyncLocalStorage<RunFenceScope | undefined>()
const fenceContext = setRunFenceContext({
  current: () => fenceScopes.getStore(),
  run: (scope, fn) => fenceScopes.run(scope, fn),
})

export function withExecutionFence<T>(execution: Execution, work: () => T): T {
  return fenceContext.run(
    {
      fenceFor: (_store, runId) =>
        !runId || runId === execution.threadId ? execution.fence : undefined,
    },
    work,
  )
}

export function withRunFence<T>(fence: RunFence, work: () => T): T {
  return fenceContext.run(
    {
      fenceFor: (_store, runId) => (runId === fence.runId ? fence : undefined),
    },
    work,
  )
}

function ownershipTimeoutMs(leaseMs: number) {
  return Math.max(1, Math.min(5000, Math.floor(leaseMs / 2)))
}

async function withOwnershipTimeout<T>(
  operation: Promise<T>,
  leaseMs: number,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new ExecutionError(
                409,
                'Execution ownership operation timed out',
              ),
            ),
          ownershipTimeoutMs(leaseMs),
        )
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export async function renewOwnership(
  workflows: Workflows,
  fence: RunFence,
  leaseMs: number,
): Promise<void> {
  const result = await withOwnershipTimeout(
    workflows.renewRunOwnership({ ...fence, leaseMs }),
    leaseMs,
  )
  if (!result.renewed) throw new ExecutionError(409, 'Execution ownership lost')
}

export async function releaseOwnership(
  workflows: Workflows,
  fence: RunFence,
  leaseMs: number,
): Promise<void> {
  let lastError: unknown
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await withOwnershipTimeout(workflows.releaseRunOwnership(fence), leaseMs)
      return
    } catch (error) {
      lastError = error
      if (attempt < 2)
        await new Promise(resolve => setTimeout(resolve, 10 * (attempt + 1)))
    }
  }
  throw lastError
}

import { ownerById } from '../../auth/identity'
export function executionFor(
  pools: BackendPools,
  workflows: Workflows,
  memory: Memory,
  options: ExecutionOptions = {},
) {
  const leaseMs = options.leaseMs ?? 300000
  const renewIntervalMs = options.renewIntervalMs ?? 60000
  const active = new Map<
    AbortController,
    { done: Promise<void>; error?: unknown }
  >()
  let closing = false
  return {
    async withExecution<T>(
      owner: { userId: string; kind?: 'anonymous' | 'member' },
      threadId: string,
      work: (execution: Execution) => Promise<T>,
    ): Promise<T> {
      if (closing) throw new ExecutionError(503, 'Backend is shutting down')
      const checkOwner = async () => {
        if (
          owner.kind === 'anonymous' &&
          (await ownerById(pools.db, owner.userId))?.kind !== 'anonymous'
        )
          throw new ExecutionError(401, 'identity_changed')
      }
      await checkOwner()
      const current = await workflows.getRunOwnership({ runId: threadId })
      if (current?.live) throw new ExecutionError(409, 'Thread is busy')
      const ownerId = randomUUID()
      const claim = await workflows.claimRunOwnership({
        runId: threadId,
        ownerId,
        leaseMs,
        expectedGeneration: current?.generation ?? 0,
      })
      if (!claim.acquired) throw new ExecutionError(409, 'Thread is busy')
      const fence: RunFence = {
        runId: threadId,
        generation: claim.record.generation,
        ownerId,
      }
      const controller = new AbortController()
      const execution: Execution = {
        threadId,
        generation: claim.record.generation,
        signal: controller.signal,
        fence,
      }
      let settle!: () => void
      const settled = new Promise<void>(resolve => {
        settle = resolve
      })
      const state: { done: Promise<void>; error?: unknown } = { done: settled }
      active.set(controller, state)
      if (closing)
        controller.abort(new ExecutionError(503, 'Backend is shutting down'))
      let renewing = false
      const renewTimer = setInterval(() => {
        if (renewing || controller.signal.aborted) return
        renewing = true
        void checkOwner()
          .then(() => renewOwnership(workflows, fence, leaseMs))
          .catch(() => {
            controller.abort(
              new ExecutionError(409, 'Execution ownership lost'),
            )
          })
          .finally(() => {
            renewing = false
          })
      }, renewIntervalMs)
      renewTimer.unref()
      try {
        await checkOwner()
        if (!(await memory.raiseRunFence(fence)))
          throw new ExecutionError(409, 'Execution superseded')
        const generation = BigInt(claim.record.generation)
        const stored = await pools.db
          .insert(threadExecutions)
          .values({ threadId, userId: owner.userId, generation })
          .onConflictDoUpdate({
            target: threadExecutions.threadId,
            set: { generation, userId: owner.userId, updatedAt: new Date() },
            setWhere: sql`${threadExecutions.generation} <= ${generation}`,
          })
          .returning({ generation: threadExecutions.generation })
        if (stored[0]?.generation !== generation)
          throw new ExecutionError(409, 'Execution superseded')
        return await fenceContext.run(
          {
            fenceFor: (_store, runId) =>
              !runId || runId === threadId ? fence : undefined,
            onConflict: () => controller.abort(),
          },
          () => work(execution),
        )
      } finally {
        clearInterval(renewTimer)
        const cleanupErrors: unknown[] = []
        try {
          await memory.retireRunFence(fence)
        } catch (error) {
          cleanupErrors.push(error)
        }
        try {
          await releaseOwnership(workflows, fence, leaseMs)
        } catch (error) {
          cleanupErrors.push(error)
        }
        try {
          if (cleanupErrors.length) {
            state.error =
              cleanupErrors.length === 1
                ? cleanupErrors[0]
                : new AggregateError(cleanupErrors, 'Execution cleanup failed')
            throw state.error
          }
        } finally {
          active.delete(controller)
          settle()
        }
      }
    },
    async guardWrite<T>(
      execution: Execution,
      write: (tx: Tx) => Promise<T>,
    ): Promise<T> {
      return pools.db.transaction(async tx => {
        const rows = await tx
          .select()
          .from(threadExecutions)
          .where(eq(threadExecutions.threadId, execution.threadId))
          .for('update')
        if (!rows[0] || rows[0].generation !== BigInt(execution.generation))
          throw new ExecutionError(409, 'Execution superseded')
        return write(tx)
      })
    },
    async shutdown() {
      closing = true
      const errors: unknown[] = []
      while (active.size > 0) {
        const pending = [...active.values()]
        for (const controller of active.keys())
          controller.abort(new ExecutionError(503, 'Backend is shutting down'))
        await Promise.all(pending.map(state => state.done))
        for (const state of pending) if (state.error) errors.push(state.error)
      }
      if (errors.length)
        throw new AggregateError(errors, 'Execution shutdown failed')
    },
  }
}
