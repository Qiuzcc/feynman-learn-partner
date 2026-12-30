import type { StorageThreadType } from '@mastra/core/memory'
import type { Memory } from '@mastra/memory'
import { and, eq, notInArray } from 'drizzle-orm'
import { chatProfilePatchSchema } from '../../mastra/memory/profile'
import { knowledgeRuns } from '../../db/schema'
import {
  withExecutionFence,
  type Execution,
  type executionFor,
} from '../execution/execution'
import type { BackendPools } from '../../db/pools'
import type { Owner } from '../../auth/identity'

export class MemoryError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export type MemoryDeps = {
  memory: Memory
  execution: ReturnType<typeof executionFor>
  db: BackendPools['db']
}

export function memoryFor({
  memory,
  db,
}: Omit<MemoryDeps, 'execution'> & Partial<Pick<MemoryDeps, 'execution'>>) {
  async function ownedThread(
    owner: Owner,
    threadId: string,
  ): Promise<StorageThreadType> {
    const thread = await memory.getThreadById({ threadId })
    if (!thread || thread.resourceId !== owner.resourceId)
      throw new MemoryError(404, 'Conversation not found')
    return thread
  }

  async function mergeWorkingMemory(
    owner: Owner,
    patch: Record<string, unknown>,
    execution: Execution,
  ): Promise<void> {
    await ownedThread(owner, execution.threadId)
    const result = chatProfilePatchSchema.safeParse(patch)
    if (!result.success)
      throw new MemoryError(400, 'Invalid working memory patch')
    await withExecutionFence(execution, () =>
      memory.mergeWorkingMemory({
        threadId: execution.threadId,
        resourceId: owner.resourceId,
        workingMemory: result.data,
      }),
    )
  }

  async function assertNoActiveKnowledgeRun(
    owner: Owner,
    threadId: string,
  ): Promise<void> {
    const active = await db
      .select({ id: knowledgeRuns.id })
      .from(knowledgeRuns)
      .where(
        and(
          eq(knowledgeRuns.userId, owner.userId),
          eq(knowledgeRuns.threadId, threadId),
          notInArray(knowledgeRuns.status, [
            'completed',
            'failed',
            'cancelled',
          ]),
        ),
      )
      .limit(1)
    if (active[0])
      throw new MemoryError(409, 'Conversation has an active knowledge run')
  }

  return {
    ownedThread,
    mergeWorkingMemory,
    assertNoActiveKnowledgeRun,
    assertDeletable: assertNoActiveKnowledgeRun,
  }
}
