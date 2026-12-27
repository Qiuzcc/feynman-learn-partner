import { createTelemetry } from '../../../src/observability/telemetry'
import type { Signal } from '../../../src/observability/operation'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'
import { inArray } from 'drizzle-orm'
import { user } from '../../../src/db/schema'
import { prepareBackendDatabase, registerClient } from '../../helpers/backend'
import { startProviders } from '../../helpers/providers'
import { startBackend } from '../../../src/api/server'
import type { ModelTestInput } from '../../../src/services/settings/model-connection-tester'

const encryptionKey = randomBytes(32).toString('base64')

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>(done => {
    resolve = done
  })
  return { promise, resolve }
}

async function waitFor(predicate: () => boolean, label: string) {
  const deadline = Date.now() + 5000
  while (!predicate()) {
    if (Date.now() > deadline) assert.fail(`Timed out waiting for ${label}`)
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

async function assertStatus(response: Response, expected: number) {
  if (response.status !== expected) assert.fail(await response.text())
  assert.equal(response.status, expected)
}

function streamText(raw: string): string {
  return raw
    .split('\n')
    .flatMap(line => {
      if (!line.startsWith('data: ')) return []
      try {
        const event = JSON.parse(line.slice(6)) as {
          type?: string
          delta?: unknown
        }
        return event.type === 'text-delta' && typeof event.delta === 'string'
          ? [event.delta]
          : []
      } catch {
        return []
      }
    })
    .join('')
}

test('同线程先冲突后释放，不同线程真实重叠', async () => {
  const pools = await prepareBackendDatabase()
  const providers = await startProviders()
  const firstUrl = 'http://127.0.0.1:4201'
  const secondUrl = 'http://127.0.0.1:4202'
  const signals: Signal[] = []
  const options = {
    telemetry: createTelemetry(s => signals.push(s)),
    pools,
    secret: 'backend-test-secret-at-least-32-characters',
    encryptionKey,
    registrationOpen: true,
    modelTester: async (input: ModelTestInput) =>
      input.models.map(model => ({
        modelId: model.modelId,
        success: true as const,
      })),
    webSearchTester: async () => {},
    runtimeFetch: (input: RequestInfo | URL, init?: RequestInit) =>
      fetch(
        typeof input === 'string'
          ? input.replace(
              'https://api.deepseek.com',
              providers.url.replace(/\/v1$/, ''),
            )
          : input,
        init,
      ),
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
    signal?: AbortSignal,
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
      ...(signal ? { signal } : {}),
    })
  const getSettings = async (client: typeof clientA, baseURL: string) =>
    (await request(client, baseURL, 'GET', '/settings')).json()
  const mutateSettings = async (
    client: typeof clientA,
    baseURL: string,
    method: string,
    path: string,
    body: unknown,
  ) => {
    const current = await getSettings(client, baseURL)
    const response = await fetch(`${baseURL}${path}`, {
      method,
      headers: {
        cookie: client.cookie,
        'X-Expected-User-Id': client.userId,
        origin: baseURL,
        'content-type': 'application/json',
        'if-match': `"${current.version}"`,
      },
      body: JSON.stringify(body),
    })
    await assertStatus(response, 200)
    return response.json()
  }
  const createModel = async (
    client: typeof clientA,
    baseURL: string,
    modelId: string,
    apiKey: string,
  ) => {
    const settings = await mutateSettings(
      client,
      baseURL,
      'POST',
      '/settings/models',
      {
        providerId: 'local',
        providerName: 'Local',
        baseUrl: providers.url,
        apiKey,
        models: [
          { modelId, contextWindow: 400000, reasoningLevels: ['none', 'high'] },
        ],
      },
    )
    return settings.models.find(
      (model: { modelId: string }) => model.modelId === modelId,
    )
  }
  const setDefault = async (
    client: typeof clientA,
    baseURL: string,
    modelEntryId: string,
  ) =>
    mutateSettings(client, baseURL, 'PUT', '/settings/conversation-defaults', {
      modelEntryId,
      reasoningLevel: 'none',
      contextUsageLimit: 200000,
    })
  const createConversation = async (
    client: typeof clientA,
    baseURL: string,
  ) => {
    const response = await request(
      client,
      baseURL,
      'POST',
      '/conversations',
      {},
    )
    await assertStatus(response, 201)
    return (await response.json()).conversation
  }
  const chatBody = (threadId: string, text: string) => ({
    messages: [
      { id: randomUUID(), role: 'user', parts: [{ type: 'text', text }] },
    ],
    memory: { thread: threadId },
  })
  const chat = (
    client: typeof clientA,
    baseURL: string,
    threadId: string,
    text: string,
    signal?: AbortSignal,
  ) =>
    request(
      client,
      baseURL,
      'POST',
      '/chat/personalAssistant',
      chatBody(threadId, text),
      signal,
    )
  let releaseGate = () => {}
  try {
    const modelA = await createModel(
      clientA,
      firstUrl,
      'model-a',
      'model-key-a',
    )
    const modelB = await createModel(
      clientB,
      secondUrl,
      'model-b',
      'model-key-b',
    )
    await setDefault(clientA, firstUrl, modelA.id)
    await setDefault(clientB, secondUrl, modelB.id)
    const a1 = await createConversation(clientA, firstUrl)
    const a2 = await createConversation(clientA, firstUrl)
    const b1 = await createConversation(clientB, secondUrl)

    const usage = async (threadId: string) => {
      const response = await request(
        clientA,
        secondUrl,
        'GET',
        '/context/usage?threadId=' + threadId,
      )
      await assertStatus(response, 200)
      return response.json()
    }
    const setBudget = async (
      threadId: string,
      contextUsageLimit: number | null,
    ) => {
      await assertStatus(
        await request(
          clientA,
          firstUrl,
          'PUT',
          '/conversations/' + threadId + '/model-config',
          {
            modelEntryId: modelA.id,
            reasoningLevel: 'none',
            contextUsageLimit,
          },
        ),
        200,
      )
    }
    // 旧记录尚无覆盖。拒绝的请求和用量查询都不应提前校准。
    assert.equal((await usage(a1.id)).messageThreshold, 128_000)
    const anonymous = await fetch(`${firstUrl}/chat/personalAssistant`, {
      method: 'POST',
      headers: { origin: firstUrl, 'content-type': 'application/json' },
      body: JSON.stringify(chatBody(a1.id, 'anonymous')),
    })
    assert.equal(anonymous.status, 401)
    assert.equal(
      anonymous.headers.get('content-type')?.includes('text/event-stream') ??
        false,
      false,
    )
    assert.equal(
      (await chat(clientB, firstUrl, a1.id, 'cross-user')).status,
      404,
    )
    assert.equal(
      (
        await request(clientA, firstUrl, 'POST', '/chat/personalAssistant', {
          ...chatBody(a1.id, 'identity'),
          memory: { thread: a1.id, resource: clientA.email },
        })
      ).status,
      400,
    )
    assert.equal(
      (
        await request(
          clientA,
          firstUrl,
          'POST',
          `/chat/personalAssistant?userId=${clientA.email}`,
          chatBody(a1.id, 'identity'),
        )
      ).status,
      400,
    )

    assert.equal((await usage(a1.id)).messageThreshold, 128_000)
    await first.execution.withExecution(
      { userId: clientA.userId },
      a2.id,
      async () => {
        assert.equal(
          (await chat(clientA, secondUrl, a2.id, 'busy')).status,
          409,
        )
        assert.equal((await usage(a2.id)).messageThreshold, 128_000)
      },
    )
    const gate = deferred()
    releaseGate = gate.resolve
    providers.setChatGate(gate.promise)
    const streamA = await chat(clientA, firstUrl, a1.id, 'a-one')
    assert.equal(streamA.status, 200)
    assert.equal(
      streamA.headers.get('content-type')?.includes('text/event-stream'),
      true,
    )
    await waitFor(() => providers.active === 1, 'first provider request')

    const conflict = await chat(clientA, secondUrl, a1.id, 'a-conflict')
    assert.equal(conflict.status, 409)
    assert.equal(
      conflict.headers.get('content-type')?.includes('text/event-stream') ??
        false,
      false,
    )

    const streamB = await chat(clientB, secondUrl, b1.id, 'b-one')
    assert.equal(streamB.status, 200)
    await waitFor(() => providers.active === 2, 'overlapping provider requests')
    assert.equal(providers.maxActive, 2)

    assert.equal(
      (await request(clientA, firstUrl, 'GET', '/context/usage')).status,
      400,
    )
    assert.equal(
      (await request(clientA, firstUrl, 'POST', '/context/compact', {})).status,
      400,
    )
    const usageDuringChat = await request(
      clientA,
      firstUrl,
      'GET',
      `/context/usage?threadId=${a1.id}`,
    )
    assert.equal(usageDuringChat.status, 200)
    const memberUsage = await usageDuringChat.json()
    assert.equal(memberUsage.enabled, true)
    assert.equal(memberUsage.messageThreshold, 160_000)
    assert.equal(memberUsage.observationThreshold, 40_000)
    assert.equal(
      (
        await request(clientA, firstUrl, 'POST', '/context/compact', {
          threadId: a1.id,
        })
      ).status,
      409,
    )
    assert.equal(
      (
        await request(clientA, firstUrl, 'POST', '/suggestions/welcome', {
          threadId: a1.id,
        })
      ).status,
      409,
    )

    releaseGate()
    const [rawA, rawB] = await Promise.all([streamA.text(), streamB.text()])
    const textA = streamText(rawA!)
    const textB = streamText(rawB!)
    assert.equal(
      providers.calls.find(
        call => call.body.stream && call.body.model === 'model-a',
      )?.body.reasoning_effort,
      'none',
    )
    assert.equal(textA.includes('reply:model-a'), true)
    assert.equal(textA.includes('reply:model-b'), false)
    assert.equal(textB.includes('reply:model-b'), true)
    assert.equal(textB.includes('reply:model-a'), false)
    assert.equal(textA.includes('model-key-a'), false)
    assert.equal(textB.includes('model-key-b'), false)
    providers.setChatGate()

    const conversationA = await (
      await request(clientA, firstUrl, 'GET', `/conversations/${a1.id}`)
    ).json()
    const conversationB = await (
      await request(clientB, secondUrl, 'GET', `/conversations/${b1.id}`)
    ).json()
    assert.equal(conversationA.conversation.title, 'title:model-a')
    assert.equal(conversationB.conversation.title, 'title:model-b')
    const messagesA = await (
      await request(
        clientA,
        firstUrl,
        'GET',
        `/conversations/${a1.id}/messages`,
      )
    ).json()
    assert.equal(JSON.stringify(messagesA).includes('reply:model-a'), true)
    assert.equal(JSON.stringify(messagesA).includes('reply:model-b'), false)
    // 在另一实例读取历史，确保用量来自持久化消息。
    const restored = await request(
      clientA,
      secondUrl,
      'GET',
      `/conversations/${a1.id}/messages`,
    )
    await assertStatus(restored, 200)
    const { messages } = await restored.json()
    assert.deepEqual(messages.at(-1).metadata.steps.at(-1).usage, {
      inputTokens: 1,
      outputTokens: 1,
    })

    // 在另一后端实例读取已持久化的配置，切换预算后由手动整理校准。
    assert.equal((await usage(a1.id)).messageThreshold, 160_000)
    for (const [limit, before, after] of [
      [400_000, 128_000, 320_000],
      [null, 320_000, 128_000],
    ] as const) {
      await setBudget(a2.id, limit)
      assert.equal((await usage(a2.id)).messageThreshold, before)
      const compact = await request(
        clientA,
        firstUrl,
        'POST',
        '/context/compact',
        { threadId: a2.id },
      )
      await assertStatus(compact, 200)
      assert.equal((await compact.json()).usage.messageThreshold, after)
      assert.equal((await usage(a2.id)).messageThreshold, after)
    }
    assert.equal((await usage(a1.id)).messageThreshold, 160_000)
    const suggestions = await request(
      clientA,
      firstUrl,
      'POST',
      '/suggestions/welcome',
      { threadId: a1.id },
    )
    assert.equal(suggestions.status, 200)
    assert.deepEqual((await suggestions.json()).suggestions, [
      'suggestion:model-a:1',
      'suggestion:model-a:2',
      'suggestion:model-a:3',
    ])
    const welcome = await request(
      clientA,
      firstUrl,
      'POST',
      '/suggestions/welcome',
      {},
    )
    assert.equal(welcome.status, 200)
    assert.deepEqual((await welcome.json()).suggestions, [
      'suggestion:model-a:1',
      'suggestion:model-a:2',
      'suggestion:model-a:3',
    ])
    assert.equal(
      (
        await request(clientA, firstUrl, 'POST', '/suggestions/welcome', {
          resourceId: clientA.email,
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
          `/context/usage?threadId=${a1.id}&resourceId=${clientA.email}`,
        )
      ).status,
      400,
    )

    for (let attempt = 0; attempt < 5; attempt += 1) providers.failNextChat()
    const failedStream = await chat(clientA, firstUrl, a1.id, 'provider-error')
    assert.equal(failedStream.status, 200)
    const failedText = await failedStream.text()
    assert.equal(failedText.includes('"type":"error"'), true)
    assert.equal(failedText.includes('Synthetic provider failure'), false)
    const afterError = await chat(clientA, firstUrl, a1.id, 'after-error')
    assert.equal(
      streamText(await afterError.text()).includes('reply:model-a'),
      true,
    )

    const failedId = failedStream.headers.get('x-request-id')
    assert.ok(failedId)
    assert.deepEqual(
      signals.filter(s => s.requestId === failedId).map(s => s.outcome),
      ['failed'],
    )
    const cancelGate = deferred()
    releaseGate = cancelGate.resolve
    providers.setChatGate(cancelGate.promise)
    const controller = new AbortController()
    const cancelled = await chat(
      clientA,
      firstUrl,
      a1.id,
      'cancel-me',
      controller.signal,
    )
    await waitFor(() => providers.active === 1, 'cancellable provider request')
    controller.abort()
    await assert.rejects(cancelled.text())
    releaseGate()
    providers.setChatGate()
    await waitFor(
      () => providers.active === 0,
      'cancelled provider request to stop',
    )

    let reconnect!: Response
    for (let attempt = 0; attempt < 100; attempt += 1) {
      reconnect = await chat(clientA, firstUrl, a1.id, 'after-cancel')
      if (reconnect.status !== 409) break
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    assert.equal(reconnect.status, 200)
    assert.equal(
      streamText(await reconnect.text()).includes('reply:model-a'),
      true,
    )

    const revoked = await request(
      clientA,
      firstUrl,
      'POST',
      '/auth/sign-out',
      {},
    )
    assert.equal(revoked.status, 200)
    assert.equal(
      (await chat(clientA, firstUrl, a1.id, 'after-revoke')).status,
      401,
    )
    assert.equal(providers.fallbackCalls, 0)
  } finally {
    releaseGate()
    providers.setChatGate()
    await Promise.all([first.close(), second.close()])
    await providers.close()
    await pools.db
      .delete(user)
      .where(inArray(user.email, [clientA.email, clientB.email]))
    await pools.close()
  }
})
