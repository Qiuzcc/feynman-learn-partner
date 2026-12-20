import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'
import type { MastraDBMessage } from '@mastra/core/agent'
import type { ConversationMessagesPage } from '../../../src/schemas/conversations'
import { eq } from 'drizzle-orm'
import { user } from '../../../src/db/schema'
import { replaceLatestUserMessage } from '../../../src/services/conversation/latest-user-edit'
import { prepareBackendDatabase, registerClient } from '../../helpers/backend'
import { startBackend } from '../../../src/api/server'

test('重启后会话分页、分支补偿与编辑后的观察记忆', async t => {
  const pools = await prepareBackendDatabase()
  const url = 'http://127.0.0.1:4223'
  const options = {
    pools,
    baseURL: url,
    origins: [url],
    secret: randomBytes(32).toString('hex'),
    encryptionKey: randomBytes(32).toString('base64'),
    registrationOpen: true,
    modelTester: async () => [{ modelId: 'local', success: true as const }],
  }
  let server = await startBackend(options)
  const suffix = randomUUID()
  t.after(async () => {
    try {
      await server.close()
    } finally {
      try {
        await pools.db
          .delete(user)
          .where(eq(user.email, 'backend-' + suffix + '@test.invalid'))
      } finally {
        await pools.close()
      }
    }
  })
  const { cookie, userId } = await registerClient(url, suffix)
  const request = (
    path: string,
    method = 'GET',
    body?: unknown,
    version?: number,
  ) =>
    fetch(url + path, {
      method,
      headers: {
        origin: url,
        cookie,
        'X-Expected-User-Id': userId,
        'content-type': 'application/json',
        ...(version === undefined ? {} : { 'if-match': '"' + version + '"' }),
      },
      body: body === undefined ? null : JSON.stringify(body),
    })
  const initial = await (await request('/settings')).json()
  const settings = await request(
    '/settings/models',
    'POST',
    {
      providerId: 'local',
      providerName: 'Local',
      baseUrl: 'http://127.0.0.1:1/v1',
      apiKey: 'synthetic',
      models: [
        {
          modelId: 'local',
          contextWindow: 200000,
          reasoningLevels: ['high'],
        },
      ],
    },
    initial.version,
  )
  assert.equal(settings.status, 200)
  const modelEntryId = (await settings.json()).models[0].id
  const created = await request('/conversations', 'POST', {
    modelConfig: {
      modelEntryId,
      reasoningLevel: 'high',
      contextUsageLimit: 200000,
    },
  })
  assert.equal(created.status, 201)
  const threadId: string = (await created.json()).conversation.id
  const path = '/conversations/' + threadId
  const thread = await server.memory.getThreadById({ threadId })
  await server.memory.updateThread({
    id: threadId,
    title: '',
    metadata: { ...thread?.metadata, fallbackTitle: 'preview' },
  })
  await server.memory.updateThread({ id: threadId, title: 'generated' })
  const persisted = await server.memory.getThreadById({ threadId })
  assert.equal(persisted?.metadata?.titleSource, 'generated')
  assert.ok(!Object.hasOwn(persisted.metadata, 'fallbackTitle'))
  const messages: MastraDBMessage[] = ['one', 'two', 'three', 'four'].map(
    (text, index) => ({
      threadId,
      resourceId: userId,
      id: randomUUID(),
      createdAt: new Date(1700000000000 + index * 1000),
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: { format: 2, parts: [{ type: 'text', text }] },
    }),
  )
  const ids = messages.map(m => m.id)
  await server.memory.saveMessages({ messages })
  assert.equal(
    (await request(path, 'PATCH', { title: 'retained' })).status,
    200,
  )
  await server.close()
  server = await startBackend(options)
  assert.equal(
    (await (await request(path)).json()).conversation.title,
    'retained',
  )
  const page = async (query: string): Promise<ConversationMessagesPage> =>
    (await request(path + '/messages' + query)).json()
  assert.equal((await page('?limit=1')).messages.length, 1)
  assert.deepEqual(await page('?limit=200'), await page(''))
  for (const query of ['?limit=0', '?limit=201', '?before=wrong'])
    assert.equal((await request(path + '/messages' + query)).status, 400)
  assert.equal(
    (
      await request(path + '/forks', 'POST', {
        messageId: ids[1],
        resourceId: 'forged',
      })
    ).status,
    400,
  )
  const newer = await page('?limit=2')
  assert.ok(newer.hasMore && newer.nextCursor)
  const older = await page(
    '?limit=2&before=' + encodeURIComponent(newer.nextCursor),
  )
  assert.equal(older.nextCursor, null)
  assert.deepEqual(
    [...older.messages, ...newer.messages].map(m => m.id),
    ids,
  )

  // Keep PostgreSQL and real thread cloning. Replace only the external observer.
  const memory = server.memory
  const store = await server.store.getStore('memory')
  assert.ok(store)
  let fail = false
  const om = {
    getRecord: (id: string) => store.getObservationalMemory(id, userId),
    clear: (id: string) => store.clearObservationalMemory(id, userId),
    observe: async ({
      threadId: id,
      messages: input,
    }: {
      threadId: string
      messages: MastraDBMessage[]
    }) => {
      if (fail) throw new Error('synthetic observation failure')
      await store.initializeObservationalMemory({
        threadId: id,
        resourceId: userId,
        scope: 'thread',
        config: {},
      })
      const record = await store.getObservationalMemory(id, userId)
      assert.ok(record)
      await store.updateActiveObservations({
        id: record.id,
        observations: 'seen',
        tokenCount: 1,
        lastObservedAt: new Date(),
        observedMessageIds: input.map(m => m.id),
      })
    },
  }
  Object.defineProperty(memory, 'omEngine', {
    value: Promise.resolve(om),
    configurable: true,
  })
  const fork = () => request(path + '/forks', 'POST', { messageId: ids[1] })
  fail = true
  assert.equal((await fork()).status, 500)
  assert.equal(
    (await (await request('/conversations')).json()).conversations.length,
    1,
  )
  fail = false
  const response = await fork()
  assert.equal(response.status, 200)
  const branch = await response.json()
  assert.notEqual(branch.conversation.id, threadId)
  assert.deepEqual(
    branch.messages.map((m: { parts: { text: string }[] }) => m.parts[0]!.text),
    ['one', 'two'],
  )
  assert.deepEqual(
    (await om.getRecord(branch.conversation.id))?.observedMessageIds,
    branch.messages.map((m: { id: string }) => m.id),
  )
  await om.observe({ threadId, messages })
  const edit = async (id: string, from: string) => {
    const next = randomUUID()
    await replaceLatestUserMessage({
      memory,
      threadId: id,
      resourceId: userId,
      replaceFromMessageId: from,
      newMessage: {
        role: 'user',
        id: next,
        parts: [{ type: 'text', text: 'edited' }],
      },
    })
    return next
  }
  const next = await edit(threadId, ids[2]!)
  assert.deepEqual(
    (await page('')).messages.map(m => m.id),
    [ids[0], ids[1], next],
  )
  assert.deepEqual(
    (await om.getRecord(threadId))?.observedMessageIds,
    ids.slice(0, 2),
  )
  await edit(branch.conversation.id, branch.messages[0].id)
  assert.ok(!(await om.getRecord(branch.conversation.id))?.activeObservations)
  for (const id of [threadId, branch.conversation.id])
    assert.equal((await request('/conversations/' + id, 'DELETE')).status, 204)
})
