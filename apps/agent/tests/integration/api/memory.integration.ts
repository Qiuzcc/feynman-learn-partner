import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'
import type { MastraDBMessage } from '@mastra/core/agent'
import { eq, inArray } from 'drizzle-orm'
import { user } from '../../../src/db/schema'
import { prepareBackendDatabase, registerClient } from '../../helpers/backend'
import { startBackend } from '../../../src/api/server'
import {
  knowledgeRuns,
  modelConnections,
  modelEntries,
  userSettings,
} from '../../../src/db/schema'

const encryptionKey = randomBytes(32).toString('base64')

test('跨线程工作记忆合并但观察记忆独立', async () => {
  const pools = await prepareBackendDatabase()
  const firstUrl = 'http://127.0.0.1:4196'
  const secondUrl = 'http://127.0.0.1:4195'
  const options = {
    pools,
    secret: 'backend-test-secret-at-least-32-characters',
    encryptionKey,
    registrationOpen: true,
  }
  const first = await startBackend({
    ...options,
    baseURL: firstUrl,
    origins: [firstUrl],
  })
  const second = await startBackend({
    ...options,
    baseURL: secondUrl,
    origins: [secondUrl],
  })
  const suffix = randomUUID()
  const clientA = await registerClient(firstUrl, `${suffix}-a`)
  const clientB = await registerClient(secondUrl, `${suffix}-b`)
  const request = async (
    client: typeof clientA,
    baseURL: string,
    method: string,
    path: string,
    body?: unknown,
  ) =>
    fetch(`${baseURL}${path}`, {
      method,
      headers: {
        cookie: client.cookie,
        'X-Expected-User-Id': client.userId,
        origin: baseURL,
        'content-type': 'application/json',
      },
      body: body === undefined ? null : JSON.stringify(body),
    })
  const createConversation = async (
    client: typeof clientA,
    baseURL: string,
    body: unknown = {},
  ) => {
    const response = await request(
      client,
      baseURL,
      'POST',
      '/conversations',
      body,
    )
    if (response.status !== 201) assert.fail(await response.text())
    return (await response.json()).conversation
  }
  try {
    const users = await pools.db
      .select()
      .from(user)
      .where(inArray(user.email, [clientA.email, clientB.email]))
    const ownerA = {
      kind: 'member' as const,
      userId: users.find(row => row.email === clientA.email)!.id,
      resourceId: users.find(row => row.email === clientA.email)!.id,
    }
    const ownerB = {
      kind: 'member' as const,
      userId: users.find(row => row.email === clientB.email)!.id,
      resourceId: users.find(row => row.email === clientB.email)!.id,
    }
    const insertModel = async (owner: typeof ownerA) => {
      const connectionId = randomUUID()
      const modelEntryId = randomUUID()
      await pools.db.insert(modelConnections).values({
        id: connectionId,
        userId: owner.userId,
        providerId: 'local',
        providerName: 'Local',
        baseUrl: 'http://127.0.0.1:1/v1',
        encryptedApiKey: 'sealed',
        nonce: 'nonce',
      })
      await pools.db.insert(modelEntries).values({
        id: modelEntryId,
        userId: owner.userId,
        connectionId,
        providerId: 'local',
        providerName: 'Local',
        baseUrl: 'http://127.0.0.1:1/v1',
        modelId: 'model-a',
        contextWindow: 200000,
        reasoningLevels: '["high"]',
      })
      await pools.db
        .insert(userSettings)
        .values({ userId: owner.userId, defaultModelEntryId: modelEntryId })
      return { connectionId, modelEntryId }
    }
    const { connectionId, modelEntryId } = await insertModel(ownerA)
    await insertModel(ownerB)
    const a1 = await createConversation(clientA, firstUrl)
    const a2 = await createConversation(clientA, secondUrl)
    const b1 = await createConversation(clientB, secondUrl)
    assert.equal(
      (
        await fetch(`${firstUrl}/conversations`, {
          headers: { origin: firstUrl },
        })
      ).status,
      401,
    )

    const listA = await request(clientA, firstUrl, 'GET', '/conversations')
    assert.equal(listA.status, 200)
    assert.deepEqual(
      (await listA.json()).conversations
        .map((row: { id: string }) => row.id)
        .sort(),
      [a1.id, a2.id].sort(),
    )
    assert.deepEqual(
      (
        await (
          await request(clientB, secondUrl, 'GET', '/conversations')
        ).json()
      ).conversations.map((row: { id: string }) => row.id),
      [b1.id],
    )
    assert.equal(
      (await request(clientB, secondUrl, 'GET', `/conversations/${a1.id}`))
        .status,
      404,
    )
    assert.equal(
      (
        await request(clientA, firstUrl, 'POST', '/conversations', {
          resourceId: ownerA.userId,
        })
      ).status,
      400,
    )
    assert.equal(
      (
        await request(
          clientA,
          firstUrl,
          'GET',
          `/conversations/${a1.id}?resourceId=${ownerA.userId}`,
        )
      ).status,
      400,
    )

    const now = new Date()
    await first.memory.saveMessages({
      messages: [
        {
          id: randomUUID(),
          threadId: a1.id,
          resourceId: ownerA.resourceId,
          role: 'user',
          content: {
            format: 2,
            parts: [{ type: 'text', text: 'owner-a-message' }],
          },
          createdAt: now,
        } as MastraDBMessage,
        {
          id: randomUUID(),
          threadId: b1.id,
          resourceId: ownerB.resourceId,
          role: 'user',
          content: {
            format: 2,
            parts: [{ type: 'text', text: 'owner-b-message' }],
          },
          createdAt: now,
        } as MastraDBMessage,
      ],
    })
    const messagesA = await request(
      clientA,
      secondUrl,
      'GET',
      `/conversations/${a1.id}/messages`,
    )
    assert.equal(messagesA.status, 200)
    const messagesBody = await messagesA.json()
    assert.equal(JSON.stringify(messagesBody).includes('owner-a-message'), true)
    assert.equal(
      JSON.stringify(messagesBody).includes('owner-b-message'),
      false,
    )
    const foreignMessages = await request(
      clientB,
      secondUrl,
      'GET',
      `/conversations/${a1.id}/messages`,
    )
    assert.equal(foreignMessages.status, 404)
    assert.equal(
      (
        await (
          await request(
            clientB,
            secondUrl,
            'GET',
            `/conversations/${b1.id}/messages`,
          )
        ).json()
      ).messages.length,
      1,
    )

    const renamed = await request(
      clientA,
      firstUrl,
      'PATCH',
      `/conversations/${a1.id}`,
      { title: 'Manual title' },
    )
    assert.equal(renamed.status, 200)
    assert.equal((await renamed.json()).conversation.titleKind, 'manual')
    assert.equal(
      (
        await request(clientB, secondUrl, 'PATCH', `/conversations/${a1.id}`, {
          title: 'Stolen',
        })
      ).status,
      404,
    )
    assert.equal(
      (
        await (
          await request(clientA, firstUrl, 'GET', `/conversations/${a1.id}`)
        ).json()
      ).conversation.title,
      'Manual title',
    )

    const defaultConversation = await createConversation(clientA, firstUrl)
    assert.equal(defaultConversation.modelConfig.modelEntryId, modelEntryId)
    const bound = await request(
      clientA,
      firstUrl,
      'PUT',
      `/conversations/${a1.id}/model-config`,
      { modelEntryId, reasoningLevel: 'high', contextUsageLimit: 200000 },
    )
    if (bound.status !== 200) assert.fail(await bound.text())
    const boundConversation = (await bound.json()).conversation
    assert.deepEqual(boundConversation.modelConfig, {
      modelEntryId,
      reasoningLevel: 'high',
      contextUsageLimit: 200000,
    })
    assert.equal(JSON.stringify(boundConversation).includes('baseUrl'), false)
    assert.equal(
      (
        await request(
          clientB,
          secondUrl,
          'PUT',
          `/conversations/${a1.id}/model-config`,
          { modelEntryId, contextUsageLimit: 200000 },
        )
      ).status,
      404,
    )

    const { memoryFor } =
      await import('../../../src/services/conversation/memory')
    const scoped = memoryFor({
      memory: first.memory,
      execution: first.execution,
      db: pools.db,
    })
    await first.execution.withExecution(ownerA, a1.id, execution =>
      assert.rejects(
        scoped.mergeWorkingMemory(ownerA, { learningProgress: {} }, execution),
        { status: 400 },
      ),
    )
    const secondScoped = memoryFor({
      memory: second.memory,
      execution: second.execution,
      db: pools.db,
    })
    await Promise.all([
      first.execution.withExecution(ownerA, a1.id, execution =>
        scoped.mergeWorkingMemory(
          ownerA,
          { name: 'first', preferences: ['图解'] },
          execution,
        ),
      ),
      second.execution.withExecution(ownerA, a2.id, execution =>
        secondScoped.mergeWorkingMemory(
          ownerA,
          { learningTopics: ['TCP'] },
          execution,
        ),
      ),
    ])
    const merged = JSON.parse(
      (await first.memory.getWorkingMemory({
        threadId: a2.id,
        resourceId: ownerA.resourceId,
      }))!,
    )
    assert.deepEqual(merged, {
      name: 'first',
      preferences: ['图解'],
      learningTopics: ['TCP'],
    })
    assert.equal(
      await first.memory.getWorkingMemory({
        threadId: b1.id,
        resourceId: ownerB.resourceId,
      }),
      null,
    )
    await first.execution.withExecution(ownerA, a2.id, execution =>
      scoped.mergeWorkingMemory(ownerA, { name: 'second' }, execution),
    )
    await second.execution.withExecution(ownerA, a1.id, execution =>
      secondScoped.mergeWorkingMemory(ownerA, { name: 'third' }, execution),
    )
    assert.equal(
      JSON.parse(
        (await first.memory.getWorkingMemory({
          threadId: a1.id,
          resourceId: ownerA.resourceId,
        }))!,
      ).name,
      'third',
    )

    const memoryStore = await first.store.getStore('memory')
    if (!memoryStore) throw new Error('Memory store unavailable')
    for (const [threadId, marker] of [
      [a1.id, 'observation-a1'],
      [a2.id, 'observation-a2'],
      [b1.id, 'observation-b1'],
    ] as const) {
      await memoryStore.initializeObservationalMemory({
        threadId,
        resourceId: threadId === b1.id ? ownerB.resourceId : ownerA.resourceId,
        scope: 'thread',
        config: {},
      })
      const record = await memoryStore.getObservationalMemory(
        threadId,
        threadId === b1.id ? ownerB.resourceId : ownerA.resourceId,
      )
      if (!record) throw new Error('Observation record unavailable')
      await memoryStore.updateActiveObservations({
        id: record.id,
        observations: marker,
        tokenCount: 1,
        lastObservedAt: new Date(),
        observedMessageIds: [],
      })
    }
    assert.equal(
      (await memoryStore.getObservationalMemory(a1.id, ownerA.resourceId))
        ?.activeObservations,
      'observation-a1',
    )
    assert.equal(
      (await memoryStore.getObservationalMemory(a2.id, ownerA.resourceId))
        ?.activeObservations,
      'observation-a2',
    )
    assert.equal(
      (await memoryStore.getObservationalMemory(b1.id, ownerB.resourceId))
        ?.activeObservations,
      'observation-b1',
    )
    const observational =
      first.memory.getMergedThreadConfig().observationalMemory
    assert.equal(
      observational && typeof observational === 'object'
        ? (observational as { scope?: string }).scope
        : undefined,
      'thread',
    )

    let release!: () => void
    const barrier = new Promise<void>(resolve => {
      release = resolve
    })
    let entered!: () => void
    const started = new Promise<void>(resolve => {
      entered = resolve
    })
    const old = first.execution.withExecution(
      ownerA,
      a1.id,
      async execution => {
        entered()
        await barrier
        await assert.rejects(
          scoped.mergeWorkingMemory(ownerA, { name: 'late' }, execution),
        )
      },
    )
    await started
    const workflows = await first.store.getStore('workflows')
    if (!workflows) throw new Error('Workflow store unavailable')
    const takeover = await workflows.claimRunOwnership({
      runId: a1.id,
      ownerId: randomUUID(),
      leaseMs: 300000,
      force: true,
    })
    assert.equal(takeover.acquired, true)
    if (takeover.acquired)
      await workflows.releaseRunOwnership({
        runId: a1.id,
        generation: takeover.record.generation,
        ownerId: takeover.record.ownerId,
      })
    let unblock!: () => void
    const blocked = new Promise<void>(resolve => {
      unblock = resolve
    })
    const active = second.execution.withExecution(ownerA, a1.id, async () => {
      await blocked
    })
    await new Promise(resolve => setTimeout(resolve, 50))
    release()
    await old
    unblock()
    await active
    assert.equal(
      JSON.stringify(
        await first.memory.getWorkingMemory({
          threadId: a1.id,
          resourceId: ownerA.resourceId,
        }),
      ).includes('late'),
      false,
    )

    let releaseDelete!: () => void
    const deleteBarrier = new Promise<void>(resolve => {
      releaseDelete = resolve
    })
    const deleting = first.execution.withExecution(ownerA, a1.id, async () => {
      await deleteBarrier
    })
    await new Promise(resolve => setTimeout(resolve, 50))
    assert.equal(
      (await request(clientA, firstUrl, 'DELETE', `/conversations/${a1.id}`))
        .status,
      409,
    )
    releaseDelete()
    await deleting

    const { documentsFor } =
      await import('../../../src/services/document/documents')
    const documents = documentsFor(ownerA, pools.db)
    const savedRunId = randomUUID()
    await first.execution.withExecution(ownerA, a1.id, async execution => {
      await documents.register(
        {
          runId: savedRunId,
          threadId: a1.id,
          anchorMessageId: null,
          outline: { modelEntryId, connectionId },
          document: { modelEntryId, connectionId },
        },
        execution.generation,
      )
      await documents.save(
        savedRunId,
        'Saved',
        'saved content',
        execution.generation,
      )
    })
    const runningRunId = randomUUID()
    await first.execution.withExecution(ownerA, a1.id, async execution => {
      await documents.register(
        {
          runId: runningRunId,
          threadId: a1.id,
          anchorMessageId: null,
          outline: { modelEntryId, connectionId },
          document: { modelEntryId, connectionId },
        },
        execution.generation,
      )
    })
    assert.equal(
      (await request(clientA, firstUrl, 'DELETE', `/conversations/${a1.id}`))
        .status,
      409,
    )
    await pools.db
      .update(knowledgeRuns)
      .set({ status: 'failed' })
      .where(eq(knowledgeRuns.id, runningRunId))
    assert.equal(
      (await request(clientB, secondUrl, 'DELETE', `/conversations/${a1.id}`))
        .status,
      404,
    )
    assert.equal(
      (await request(clientA, secondUrl, 'DELETE', `/conversations/${a1.id}`))
        .status,
      204,
    )
    assert.equal(
      (await request(clientA, firstUrl, 'GET', `/conversations/${a1.id}`))
        .status,
      404,
    )
    assert.equal(
      (await documents.list({ tab: 'recent', sort: 'recent', query: '' }))
        .length,
      1,
    )
  } finally {
    await Promise.all([first.close(), second.close()])
    await pools.db
      .delete(user)
      .where(inArray(user.email, [clientA.email, clientB.email]))
    await pools.close()
  }
})
