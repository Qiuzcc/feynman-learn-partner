import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { prepareBackendDatabase } from '../../helpers/backend'
import { createBackendStorage } from '../../../src/runtime/mastra'
import {
  executionFor,
  withRunFence,
} from '../../../src/services/execution/execution'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { Mastra } from '@mastra/core/mastra'
import { createStep, createWorkflow } from '@mastra/core/workflows'
import { knowledgeDocuments, knowledgeRuns, user } from '../../../src/db/schema'
import { documentsFor } from '../../../src/services/document/documents'

test('接管后旧代不能迟写', async () => {
  const pools = await prepareBackendDatabase()
  const backend = await createBackendStorage(pools)
  const workflows = await backend.store.getStore('workflows')
  const memory = await backend.store.getStore('memory')
  if (!workflows || !memory) throw new Error('Stores unavailable')
  const first = executionFor(pools, workflows, memory)
  const second = executionFor(pools, workflows, memory)
  let releaseWorkflow!: () => void
  const workflowBarrier = new Promise<void>(resolve => {
    releaseWorkflow = resolve
  })
  let workflowEntered!: () => void
  const workflowStarted = new Promise<void>(resolve => {
    workflowEntered = resolve
  })
  const waitingStep = createStep({
    id: 'wait',
    inputSchema: z.object({}),
    outputSchema: z.object({}),
    execute: async () => {
      workflowEntered()
      await workflowBarrier
      return {}
    },
  })
  const workflow = createWorkflow({
    id: 'execution-fence-test',
    inputSchema: z.object({}),
    outputSchema: z.object({}),
  })
    .then(waitingStep)
    .commit()
  const mastra = new Mastra({
    storage: backend.store,
    logger: false,
    workflows: { 'execution-fence-test': workflow },
  })
  const registeredWorkflow = mastra.getWorkflow('execution-fence-test')!
  const threadId = randomUUID()
  const owner = { userId: randomUUID() }
  const documentRunId = randomUUID()
  await pools.db.insert(user).values({
    id: owner.userId,
    name: 'execution',
    email: `${owner.userId}@test.invalid`,
  })
  try {
    const now = new Date()
    await memory.saveThread({
      thread: {
        id: threadId,
        resourceId: owner.userId,
        title: 'test',
        createdAt: now,
        updatedAt: now,
      },
    })
    await pools.db.insert(knowledgeRuns).values({
      id: documentRunId,
      userId: owner.userId,
      threadId,
      status: 'running',
    })
    let release!: () => void
    const barrier = new Promise<void>(resolve => {
      release = resolve
    })
    let entered!: () => void
    const started = new Promise<void>(resolve => {
      entered = resolve
    })
    let workflowRunId = ''
    const old = first.withExecution(owner, threadId, async execution => {
      const workflowClaim = await workflows.claimRunOwnership({
        runId: randomUUID(),
        ownerId: randomUUID(),
        leaseMs: 300000,
      })
      if (!workflowClaim.acquired) throw new Error('Workflow claim failed')
      workflowRunId = workflowClaim.record.runId
      const workflowFence = {
        runId: workflowRunId,
        generation: workflowClaim.record.generation,
        ownerId: workflowClaim.record.ownerId,
      }
      const run = await registeredWorkflow.createRun({
        runId: workflowRunId,
        resourceId: owner.userId,
      })
      const workflowWrite = withRunFence(workflowFence, () =>
        run.start({ inputData: {} }),
      )
      await workflowStarted
      entered()
      await barrier
      const lateWrites = { messages: 0, memory: 0, snapshots: 0, documents: 0 }
      try {
        await memory.saveMessages({
          messages: [
            {
              id: randomUUID(),
              threadId,
              resourceId: owner.userId,
              role: 'user',
              content: { format: 2, parts: [{ type: 'text', text: 'late' }] },
              createdAt: now,
            } as never,
          ],
          fence: execution.fence,
        })
      } catch {
        lateWrites.messages++
      }
      try {
        await backend.memory.mergeWorkingMemory({
          threadId,
          resourceId: owner.userId,
          workingMemory: JSON.stringify({ name: 'late' }),
        })
      } catch {
        lateWrites.memory++
      }
      try {
        await workflowWrite
      } catch {
        lateWrites.snapshots++
      }
      try {
        await documentsFor(owner, pools.db).save(
          documentRunId,
          'late',
          'late',
          execution.generation,
        )
      } catch {
        lateWrites.documents++
      }
      await workflows.releaseRunOwnership(workflowFence).catch(() => {})
      return lateWrites
    })
    await started
    const takeover = await workflows.claimRunOwnership({
      runId: threadId,
      ownerId: randomUUID(),
      leaseMs: 300000,
      force: true,
    })
    assert.equal(takeover.acquired, true)
    if (takeover.acquired)
      await workflows.releaseRunOwnership({
        runId: threadId,
        generation: takeover.record.generation,
        ownerId: takeover.record.ownerId,
      })
    const workflowTakeover = await workflows.claimRunOwnership({
      runId: workflowRunId,
      ownerId: randomUUID(),
      leaseMs: 300000,
      force: true,
    })
    assert.equal(workflowTakeover.acquired, true)
    if (workflowTakeover.acquired)
      await workflows.releaseRunOwnership({
        runId: workflowRunId,
        generation: workflowTakeover.record.generation,
        ownerId: workflowTakeover.record.ownerId,
      })
    let unblock!: () => void
    const blocked = new Promise<void>(resolve => {
      unblock = resolve
    })
    const active = second.withExecution(owner, threadId, async () => {
      await blocked
    })
    await new Promise(resolve => setTimeout(resolve, 50))
    release()
    releaseWorkflow()
    assert.deepEqual(await old, {
      messages: 1,
      memory: 1,
      snapshots: 1,
      documents: 1,
    })
    const saved = await pools.db
      .select()
      .from(knowledgeDocuments)
      .where(eq(knowledgeDocuments.runId, documentRunId))
    assert.equal(saved.length, 0)
    unblock()
    await active
    const result = await second.withExecution(owner, threadId, async () => 'ok')
    assert.equal(result, 'ok')
    let conflict = 0
    let releaseConflict!: () => void
    const conflictBarrier = new Promise<void>(resolve => {
      releaseConflict = resolve
    })
    const activeConflict = second.withExecution(owner, threadId, async () => {
      await conflictBarrier
    })
    await new Promise(resolve => setTimeout(resolve, 50))
    const parallel = second
      .withExecution(owner, threadId, async () => 'bad')
      .catch(error => {
        conflict = error.status
        return null
      })
    assert.equal(await parallel, null)
    releaseConflict()
    await activeConflict
    assert.equal(conflict, 409)
    let overlap = false
    await Promise.all([
      first.withExecution(owner, randomUUID(), async () => {}),
      second.withExecution(owner, randomUUID(), async () => {
        overlap = true
      }),
    ])
    assert.equal(overlap, true)
  } finally {
    await pools.db.delete(user).where(eq(user.id, owner.userId))
    await backend.close()
    await pools.close()
  }
})

test('续约失败会取消执行并释放线程', async () => {
  const pools = await prepareBackendDatabase()
  const backend = await createBackendStorage(pools)
  const workflows = await backend.store.getStore('workflows')
  const memory = await backend.store.getStore('memory')
  if (!workflows || !memory) throw new Error('Stores unavailable')
  let renewals = 0
  const flakyWorkflows = new Proxy(workflows, {
    get(target, property) {
      if (property === 'renewRunOwnership')
        return async () => {
          renewals += 1
          return { renewed: false as const, record: null }
        }
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  const execution = Reflect.apply(executionFor, undefined, [
    pools,
    flakyWorkflows,
    memory,
    { leaseMs: 40, renewIntervalMs: 5 },
  ]) as ReturnType<typeof executionFor>
  const threadId = randomUUID()
  const owner = { userId: randomUUID() }
  await pools.db.insert(user).values({
    id: owner.userId,
    name: 'renewal',
    email: `${owner.userId}@test.invalid`,
  })
  try {
    const now = new Date()
    await memory.saveThread({
      thread: {
        id: threadId,
        resourceId: owner.userId,
        title: 'renewal',
        createdAt: now,
        updatedAt: now,
      },
    })
    const result = await execution.withExecution(
      owner,
      threadId,
      async current => {
        await new Promise(resolve => setTimeout(resolve, 100))
        return {
          aborted: current.signal.aborted,
          status: (current.signal.reason as { status?: number } | undefined)
            ?.status,
        }
      },
    )
    assert.deepEqual(result, { aborted: true, status: 409 })
    assert.equal(renewals > 0, true)
    assert.equal(
      await execution.withExecution(owner, threadId, async () => 'ok'),
      'ok',
    )
  } finally {
    await pools.db.delete(user).where(eq(user.id, owner.userId))
    await backend.close()
    await pools.close()
  }
})

test('续约超时会取消执行并释放线程', async () => {
  const pools = await prepareBackendDatabase()
  const backend = await createBackendStorage(pools)
  const workflows = await backend.store.getStore('workflows')
  const memory = await backend.store.getStore('memory')
  if (!workflows || !memory) throw new Error('Stores unavailable')
  const hangingWorkflows = new Proxy(workflows, {
    get(target, property) {
      if (property === 'renewRunOwnership')
        return () => new Promise<never>(() => {})
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  const execution = executionFor(pools, hangingWorkflows, memory, {
    leaseMs: 40,
    renewIntervalMs: 5,
  })
  const threadId = randomUUID()
  const owner = { userId: randomUUID() }
  await pools.db.insert(user).values({
    id: owner.userId,
    name: 'renewal-timeout',
    email: `${owner.userId}@test.invalid`,
  })
  try {
    const result = await execution.withExecution(
      owner,
      threadId,
      async current => {
        await new Promise(resolve => setTimeout(resolve, 100))
        return {
          aborted: current.signal.aborted,
          status: (current.signal.reason as { status?: number } | undefined)
            ?.status,
        }
      },
    )
    assert.deepEqual(result, { aborted: true, status: 409 })
    assert.equal(
      await execution.withExecution(owner, threadId, async () => 'ok'),
      'ok',
    )
  } finally {
    await pools.db.delete(user).where(eq(user.id, owner.userId))
    await backend.close()
    await pools.close()
  }
})

test('关闭时报告执行权释放失败', async () => {
  const pools = await prepareBackendDatabase()
  const backend = await createBackendStorage(pools)
  const workflows = await backend.store.getStore('workflows')
  const memory = await backend.store.getStore('memory')
  if (!workflows || !memory) throw new Error('Stores unavailable')
  let releaseAttempts = 0
  const failingWorkflows = new Proxy(workflows, {
    get(target, property) {
      if (property === 'releaseRunOwnership')
        return async () => {
          releaseAttempts += 1
          throw new Error('Synthetic release failure')
        }
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  const execution = executionFor(pools, failingWorkflows, memory)
  const owner = { userId: randomUUID() }
  await pools.db.insert(user).values({
    id: owner.userId,
    name: 'release-failure',
    email: `${owner.userId}@test.invalid`,
  })
  try {
    let entered!: () => void
    const started = new Promise<void>(resolve => {
      entered = resolve
    })
    const running = execution.withExecution(
      owner,
      randomUUID(),
      async ({ signal }) => {
        entered()
        await new Promise<void>((_, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason), {
            once: true,
          }),
        )
      },
    )
    await started
    await assert.rejects(execution.shutdown(), AggregateError)
    await assert.rejects(running, /Synthetic release failure/)
    assert.equal(releaseAttempts, 3)
  } finally {
    await pools.db.delete(user).where(eq(user.id, owner.userId))
    await backend.close()
    await pools.close()
  }
})

test('记忆代次提升失败时不得开始执行', async () => {
  const pools = await prepareBackendDatabase()
  const backend = await createBackendStorage(pools)
  const workflows = await backend.store.getStore('workflows')
  const memory = await backend.store.getStore('memory')
  if (!workflows || !memory) throw new Error('Stores unavailable')
  const rejectingMemory = new Proxy(memory, {
    get(target, property) {
      if (property === 'raiseRunFence') return async () => false
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  const execution = executionFor(pools, workflows, rejectingMemory)
  const owner = { userId: randomUUID() }
  await pools.db.insert(user).values({
    id: owner.userId,
    name: 'fence',
    email: `${owner.userId}@test.invalid`,
  })
  try {
    let called = false
    await assert.rejects(
      execution.withExecution(owner, randomUUID(), async () => {
        called = true
      }),
      { status: 409 },
    )
    assert.equal(called, false)
  } finally {
    await pools.db.delete(user).where(eq(user.id, owner.userId))
    await backend.close()
    await pools.close()
  }
})
