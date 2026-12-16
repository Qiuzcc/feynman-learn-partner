import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { prepareBackendDatabase } from './fixture'
import { createBackendStorage } from './storage'
import { executionFor } from './execution'
import { eq, sql } from 'drizzle-orm'
import { user } from '../db/schema'

test('接管后旧代不能迟写', async () => {
  const pools = await prepareBackendDatabase()
  const backend = await createBackendStorage(pools)
  const workflows = await backend.store.getStore('workflows')
  const memory = await backend.store.getStore('memory')
  if (!workflows || !memory) throw new Error('Stores unavailable')
  const first = executionFor(pools, workflows, memory)
  const second = executionFor(pools, workflows, memory)
  const threadId = randomUUID()
  const owner = { userId: randomUUID() }
  await pools.db.insert(user).values({ id: owner.userId, name: 'execution', email: `${owner.userId}@test.invalid` })
  try {
    const now = new Date()
    await memory.saveThread({ thread: { id: threadId, resourceId: owner.userId, title: 'test', createdAt: now, updatedAt: now } })
    let release!: () => void
    const barrier = new Promise<void>(resolve => { release = resolve })
    let entered!: () => void
    const started = new Promise<void>(resolve => { entered = resolve })
    const old = first.withExecution(owner, threadId, async execution => {
      entered()
      await barrier
      const lateWrites = { messages: 0, memory: 0, snapshots: 0, documents: 0 }
      try { await memory.saveMessages({ messages: [{ id: randomUUID(), threadId, resourceId: owner.userId, role: 'user', content: { format: 2, parts: [{ type: 'text', text: 'late' }] }, createdAt: now } as never], fence: execution.fence }) } catch { lateWrites.messages++ }
      try { await first.guardWrite(execution, async tx => { await tx.execute(sql`select 1`) }) } catch { lateWrites.documents++ }
      return lateWrites
    })
    await started
    const takeover = await workflows.claimRunOwnership({ runId: threadId, ownerId: randomUUID(), leaseMs: 300000, force: true })
    assert.equal(takeover.acquired, true)
    if (takeover.acquired) await workflows.releaseRunOwnership({ runId: threadId, generation: takeover.record.generation, ownerId: takeover.record.ownerId })
    let unblock!: () => void
    const blocked = new Promise<void>(resolve => { unblock = resolve })
    const active = second.withExecution(owner, threadId, async () => { await blocked })
    await new Promise(resolve => setTimeout(resolve, 50))
    release()
    assert.deepEqual(await old, { messages: 1, memory: 0, snapshots: 0, documents: 1 })
    unblock()
    await active
    const result = await second.withExecution(owner, threadId, async () => 'ok')
    assert.equal(result, 'ok')
    let conflict = 0
    let releaseConflict!: () => void
    const conflictBarrier = new Promise<void>(resolve => { releaseConflict = resolve })
    const activeConflict = second.withExecution(owner, threadId, async () => { await conflictBarrier })
    await new Promise(resolve => setTimeout(resolve, 50))
    const parallel = second.withExecution(owner, threadId, async () => 'bad').catch(error => { conflict = error.status; return null })
    assert.equal(await parallel, null)
    releaseConflict()
    await activeConflict
    assert.equal(conflict, 409)
    let overlap = false
    await Promise.all([first.withExecution(owner, randomUUID(), async () => {}), second.withExecution(owner, randomUUID(), async () => { overlap = true })])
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
      if (property === 'renewRunOwnership') return async () => {
        renewals += 1
        return { renewed: false as const, record: null }
      }
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  const execution = Reflect.apply(executionFor, undefined, [pools, flakyWorkflows, memory, { leaseMs: 40, renewIntervalMs: 5 }]) as ReturnType<typeof executionFor>
  const threadId = randomUUID()
  const owner = { userId: randomUUID() }
  await pools.db.insert(user).values({ id: owner.userId, name: 'renewal', email: `${owner.userId}@test.invalid` })
  try {
    const now = new Date()
    await memory.saveThread({ thread: { id: threadId, resourceId: owner.userId, title: 'renewal', createdAt: now, updatedAt: now } })
    const result = await execution.withExecution(owner, threadId, async current => {
      await new Promise(resolve => setTimeout(resolve, 100))
      return { aborted: current.signal.aborted, status: (current.signal.reason as { status?: number } | undefined)?.status }
    })
    assert.deepEqual(result, { aborted: true, status: 409 })
    assert.equal(renewals > 0, true)
    assert.equal(await execution.withExecution(owner, threadId, async () => 'ok'), 'ok')
  } finally {
    await pools.db.delete(user).where(eq(user.id, owner.userId))
    await backend.close()
    await pools.close()
  }
})
