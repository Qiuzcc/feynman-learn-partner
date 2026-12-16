import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { setRunFenceContext, type RunFence, type RunFenceScope, type WorkflowsStorage, type MemoryStorage } from '@mastra/core/storage'
import { threadExecutions } from '../db/schema'
import type { BackendPools } from './storage'

export type Execution = { threadId: string; generation: number; signal: AbortSignal; fence: RunFence }
export type ExecutionOptions = { leaseMs?: number; renewIntervalMs?: number }
type Tx = Parameters<Parameters<BackendPools['db']['transaction']>[0]>[0]
type Workflows = WorkflowsStorage
type Memory = MemoryStorage
export class ExecutionError extends Error { constructor(readonly status: number, message: string) { super(message) } }

const fenceScopes = new AsyncLocalStorage<RunFenceScope | undefined>()
const fenceContext = setRunFenceContext({
  current: () => fenceScopes.getStore(),
  run: (scope, fn) => fenceScopes.run(scope, fn),
})

export function withExecutionFence<T>(execution: Execution, work: () => T): T {
  return fenceContext.run({ fenceFor: (_store, runId) => !runId || runId === execution.threadId ? execution.fence : undefined }, work)
}

export function withRunFence<T>(fence: RunFence, work: () => T): T {
  return fenceContext.run({ fenceFor: (_store, runId) => runId === fence.runId ? fence : undefined }, work)
}

export function executionFor(pools: BackendPools, workflows: Workflows, memory: Memory, options: ExecutionOptions = {}) {
  const leaseMs = options.leaseMs ?? 300000
  const renewIntervalMs = options.renewIntervalMs ?? 60000
  const active = new Map<AbortController, Promise<void>>()
  let closing = false
  return {
    async withExecution<T>(owner: { userId: string }, threadId: string, work: (execution: Execution) => Promise<T>): Promise<T> {
      if (closing) throw new ExecutionError(503, 'Backend is shutting down')
      const current = await workflows.getRunOwnership({ runId: threadId })
      if (current?.live) throw new ExecutionError(409, 'Thread is busy')
      const ownerId = randomUUID()
      const claim = await workflows.claimRunOwnership({ runId: threadId, ownerId, leaseMs, expectedGeneration: current?.generation ?? 0 })
      if (!claim.acquired) throw new ExecutionError(409, 'Thread is busy')
      const fence: RunFence = { runId: threadId, generation: claim.record.generation, ownerId }
      const controller = new AbortController()
      const execution: Execution = { threadId, generation: claim.record.generation, signal: controller.signal, fence }
      let settle!: () => void
      const settled = new Promise<void>(resolve => { settle = resolve })
      active.set(controller, settled)
      if (closing) controller.abort(new ExecutionError(503, 'Backend is shutting down'))
      let renewing = false
      const renewTimer = setInterval(() => {
        if (renewing || controller.signal.aborted) return
        renewing = true
        void workflows.renewRunOwnership({ ...fence, leaseMs }).then(result => {
          if (!result.renewed) controller.abort(new ExecutionError(409, 'Execution ownership lost'))
        }).catch(() => {
          controller.abort(new ExecutionError(409, 'Execution ownership lost'))
        }).finally(() => { renewing = false })
      }, renewIntervalMs)
      renewTimer.unref()
      try {
        await memory.raiseRunFence(fence)
        await pools.db.insert(threadExecutions).values({ threadId, userId: owner.userId, generation: BigInt(claim.record.generation) }).onConflictDoUpdate({ target: threadExecutions.threadId, set: { generation: BigInt(claim.record.generation), userId: owner.userId, updatedAt: new Date() } })
        return await fenceContext.run({ fenceFor: (_store, runId) => !runId || runId === threadId ? fence : undefined, onConflict: () => controller.abort() }, () => work(execution))
      } finally {
        clearInterval(renewTimer)
        try { await memory.retireRunFence(fence) }
        finally {
          try { await workflows.releaseRunOwnership(fence) }
          finally {
            active.delete(controller)
            settle()
          }
        }
      }
    },
    async guardWrite<T>(execution: Execution, write: (tx: Tx) => Promise<T>): Promise<T> {
      return pools.db.transaction(async tx => {
        const rows = await tx.select().from(threadExecutions).where(eq(threadExecutions.threadId, execution.threadId)).for('update')
        if (!rows[0] || rows[0].generation !== BigInt(execution.generation)) throw new ExecutionError(409, 'Execution superseded')
        return write(tx)
      })
    },
    async shutdown() {
      closing = true
      while (active.size > 0) {
        const pending = [...active.values()]
        for (const controller of active.keys()) controller.abort(new ExecutionError(503, 'Backend is shutting down'))
        await Promise.allSettled(pending)
      }
    },
  }
}
