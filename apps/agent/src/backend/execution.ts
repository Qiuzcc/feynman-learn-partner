import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import type { RunFence, WorkflowsStorage, MemoryStorage } from '@mastra/core/storage'
import { threadExecutions } from '../db/schema'
import type { BackendPools } from './storage'

export type Execution = { threadId: string; generation: number; signal: AbortSignal; fence: RunFence }
type Tx = Parameters<Parameters<BackendPools['db']['transaction']>[0]>[0]
type Workflows = WorkflowsStorage
type Memory = MemoryStorage
export class ExecutionError extends Error { constructor(readonly status: number, message: string) { super(message) } }

export function executionFor(pools: BackendPools, workflows: Workflows, memory: Memory) {
  return {
    async withExecution<T>(owner: { userId: string }, threadId: string, work: (execution: Execution) => Promise<T>): Promise<T> {
      const current = await workflows.getRunOwnership({ runId: threadId })
      if (current?.live) throw new ExecutionError(409, 'Thread is busy')
      const ownerId = randomUUID()
      const claim = await workflows.claimRunOwnership({ runId: threadId, ownerId, leaseMs: 300000, expectedGeneration: current?.generation ?? 0 })
      if (!claim.acquired) throw new ExecutionError(409, 'Thread is busy')
      const fence: RunFence = { runId: threadId, generation: claim.record.generation, ownerId }
      const execution: Execution = { threadId, generation: claim.record.generation, signal: new AbortController().signal, fence }
      await memory.raiseRunFence(fence)
      await pools.db.insert(threadExecutions).values({ threadId, userId: owner.userId, generation: BigInt(claim.record.generation) }).onConflictDoUpdate({ target: threadExecutions.threadId, set: { generation: BigInt(claim.record.generation), userId: owner.userId, updatedAt: new Date() } })
      try { return await work(execution) }
      finally {
        await memory.retireRunFence(fence)
        await workflows.releaseRunOwnership(fence)
      }
    },
    async guardWrite<T>(execution: Execution, write: (tx: Tx) => Promise<T>): Promise<T> {
      return pools.db.transaction(async tx => {
        const rows = await tx.select().from(threadExecutions).where(eq(threadExecutions.threadId, execution.threadId)).for('update')
        if (!rows[0] || rows[0].generation !== BigInt(execution.generation)) throw new ExecutionError(409, 'Execution superseded')
        return write(tx)
      })
    },
  }
}
