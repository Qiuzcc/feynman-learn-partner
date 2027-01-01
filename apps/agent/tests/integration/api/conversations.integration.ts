import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'
import type { MastraDBMessage } from '@mastra/core/agent'
import type { ConversationMessagesPage } from '../../../src/schemas/conversations'
import { eq } from 'drizzle-orm'
import { user } from '../../../src/db/schema'
import { startProviders } from '../../helpers/providers'
import { prepareBackendDatabase, registerClient } from '../../helpers/backend'
import { startBackend } from '../../../src/api/server'

test('重启后会话分页、分支补偿与编辑后的观察记忆', async t => {
  const pools = await prepareBackendDatabase()
  const provider = await startProviders()
  const url = 'http://127.0.0.1:4223'
  const options = {
    pools,
    baseURL: url,
    origins: [url],
    secret: randomBytes(32).toString('hex'),
    encryptionKey: randomBytes(32).toString('base64'),
    registrationOpen: true,
    modelTester: async () => [
      { modelId: 'local', success: true as const },
      { modelId: 'other', success: true as const },
    ],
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
        await provider.close()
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
      baseUrl: provider.url,
      apiKey: 'synthetic',
      models: [
        {
          modelId: 'local',
          contextWindow: 1000000,
          reasoningLevels: ['high', 'none'],
        },
        { modelId: 'other', contextWindow: 128000, reasoningLevels: [] },
      ],
    },
    initial.version,
  )
  assert.equal(settings.status, 200)
  const { models } = await settings.json()
  const modelEntryId = models.find(
    (m: { modelId: string }) => m.modelId === 'local',
  ).id
  const otherModelId = models.find(
    (m: { modelId: string }) => m.modelId === 'other',
  ).id
  const created = await request('/conversations', 'POST', {
    modelConfig: {
      modelEntryId,
      reasoningLevel: 'high',
    },
  })
  assert.equal(created.status, 201)
  const threadId: string = (await created.json()).conversation.id
  const path = '/conversations/' + threadId
  for (const limit of [400000, 1000000, null, 200000]) {
    const legacy = await request(path + '/model-config', 'PUT', {
      modelEntryId,
      reasoningLevel: 'none',
      contextUsageLimit: limit,
    })
    assert.equal(legacy.status, 200)
    const changed = await request(path + '/model-config', 'PUT', {
      modelEntryId,
      reasoningLevel: 'high',
    })
    assert.equal(changed.status, 200)
    assert.deepEqual((await changed.json()).conversation.modelConfig, {
      modelEntryId,
      reasoningLevel: 'high',
      contextUsageLimit: limit,
    })
  }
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

  const usage = async (id: string) => {
    const response = await request('/context/usage?threadId=' + id)
    assert.equal(response.status, 200)
    return response.json()
  }
  // 只替换外部观察调用，保留引擎的记录初始化、配置更新和清除逻辑。
  const om = await server.memory.omEngine
  assert.ok(om)
  let fail = false
  t.mock.method(
    om,
    'observe',
    async (opts: Parameters<typeof om.observe>[0]) => {
      if (fail) throw new Error('synthetic observation failure')
      assert.equal(opts.force, true)
      const { threadId: id, resourceId, messages: input } = opts
      assert.equal(resourceId, userId)
      const observed =
        input ??
        (await server.memory.recall({ threadId: id, perPage: false })).messages
      const record = await om.getOrCreateRecord(id, resourceId)
      await om.getStorage().updateActiveObservations({
        id: record.id,
        observations: 'seen',
        tokenCount: 1,
        lastObservedAt: new Date(),
        observedMessageIds: observed.map(m => m.id),
      })
      return {
        observed: true,
        reflected: false,
        record: await om.getRecord(id, resourceId),
      }
    },
  )
  const compact = await request('/context/compact', 'POST', { threadId })
  assert.equal(compact.status, 200)
  assert.equal((await compact.json()).usage.messageThreshold, 160_000)
  assert.ok(
    (await om.getRecord(threadId, userId))?.observedMessageIds?.includes(
      ids[2]!,
    ),
  )
  const fork = () => request(path + '/forks', 'POST', { messageId: ids[1] })
  fail = true
  assert.equal((await fork()).status, 500)
  assert.equal(
    (await (await request('/conversations')).json()).conversations.length,
    1,
  )
  fail = false
  const failedUpdate = t.mock.method(
    server.memory,
    'updateObservationalMemoryConfig',
    async () => {
      throw new Error('synthetic branch threshold failure')
    },
  )
  assert.equal((await fork()).status, 500)
  assert.equal(failedUpdate.mock.callCount(), 1)
  failedUpdate.mock.restore()
  assert.equal(
    (await (await request('/conversations')).json()).conversations.length,
    1,
  )
  assert.equal((await usage(threadId)).messageThreshold, 160_000)
  const response = await fork()
  assert.equal(response.status, 200)
  const branch = await response.json()
  const branchId = branch.conversation.id
  assert.equal((await usage(branchId)).messageThreshold, 160_000)
  assert.notEqual(branch.conversation.id, threadId)
  assert.deepEqual(
    branch.messages.map((m: { parts: { text: string }[] }) => m.parts[0]!.text),
    ['one', 'two'],
  )
  assert.deepEqual(
    (await om.getRecord(branchId, userId))?.observedMessageIds,
    branch.messages.map((m: { id: string }) => m.id),
  )
  const chat = (id: string, next: string, from?: string) =>
    request('/chat/personalAssistant', 'POST', {
      memory: { thread: id },
      replaceFromMessageId: from,
      messages: [
        {
          role: 'user',
          id: next,
          parts: [{ type: 'text', text: from ? 'edited' : 'next' }],
        },
      ],
    })
  const send = async (id: string, from?: string) => {
    const next = randomUUID()
    const reply = await chat(id, next, from)
    assert.equal(reply.status, 200)
    const stream = await reply.text()
    assert.match(stream, /"type":"finish"/)
    assert.doesNotMatch(stream, /"type":"error"/)
    return next
  }
  const snapshot = await om.getRecord(threadId, userId)
  fail = true
  assert.equal((await chat(threadId, randomUUID(), ids[2]!)).status, 500)
  fail = false
  const restored = await om.getRecord(threadId, userId)
  assert.equal(restored?.id, snapshot?.id)
  assert.deepEqual(restored?.observedMessageIds, snapshot?.observedMessageIds)
  assert.equal((await usage(threadId)).messageThreshold, 160_000)
  assert.deepEqual(
    (await page('')).messages.map(m => m.id),
    ids,
  )
  const next = await send(threadId, ids[2]!)
  const edited = (await page('')).messages
  assert.deepEqual(
    edited.filter(m => m.role === 'user').map(m => m.id),
    [ids[0], next],
  )
  assert.ok(!edited.some(m => m.id === ids[3]))
  assert.deepEqual(
    (await om.getRecord(threadId, userId))?.observedMessageIds,
    ids.slice(0, 2),
  )
  assert.equal((await usage(threadId)).messageThreshold, 160_000)
  await send(branchId, branch.messages[0].id)
  assert.ok(!(await om.getRecord(branchId, userId))?.activeObservations)
  assert.equal((await usage(branchId)).messageThreshold, 160_000)

  await server.close()
  server = await startBackend(options)
  assert.equal((await usage(threadId)).messageThreshold, 160_000)
  assert.equal((await usage(branchId)).messageThreshold, 160_000)
  const switched = await request(
    '/conversations/' + branchId + '/model-config',
    'PUT',
    { modelEntryId: otherModelId },
  )
  assert.equal(switched.status, 200)
  assert.equal(
    (await switched.json()).conversation.modelConfig.contextUsageLimit,
    128000,
  )
  await send(branchId)
  assert.equal((await usage(branchId)).messageThreshold, 102400)
  const reset = await request(
    '/conversations/' + branchId + '/model-config',
    'PUT',
    {
      modelEntryId: otherModelId,
      contextUsageLimit: null,
    },
  )
  assert.equal(reset.status, 200)
  await send(branchId)
  assert.equal(
    provider.calls.findLast(call => call.body.stream)?.body.model,
    'other',
  )
  assert.equal((await usage(branchId)).messageThreshold, 128_000)
  assert.equal((await usage(threadId)).messageThreshold, 160_000)
  assert.deepEqual(
    (await page('')).messages.map(m => m.id),
    edited.map(m => m.id),
  )
  for (const id of [threadId, branch.conversation.id])
    assert.equal((await request('/conversations/' + id, 'DELETE')).status, 204)
})
