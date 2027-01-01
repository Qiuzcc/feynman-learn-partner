import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'
import { generateText, streamText, type LanguageModel } from 'ai'
import { eq, inArray } from 'drizzle-orm'
import { user, userSettings } from '../../../src/db/schema'
import type { RuntimeModelResolver } from '../../../src/mastra/models/model-registry'
import { prepareBackendDatabase, registerClient } from '../../helpers/backend'
import { createBailianFixture, startProviders } from '../../helpers/providers'
import { startBackend } from '../../../src/api/server'

const encryptionKey = randomBytes(32).toString('base64')

test('双用户并行解析各自模型及搜索', async t => {
  const previous = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'synthetic-global'
  t.after(() => {
    if (previous === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = previous
  })
  const pools = await prepareBackendDatabase()
  const providers = await startProviders()
  const ali = createBailianFixture(providers.url)
  const url = 'http://127.0.0.1:4194'
  const server = await startBackend({
    pools,
    baseURL: url,
    origins: [url],
    secret: 'backend-test-secret-at-least-32-characters',
    encryptionKey,
    registrationOpen: true,
    modelTester: async input =>
      input.models.map(model => ({ modelId: model.modelId, success: true })),
    webSearchTester: async () => {},
    runtimeFetch: (input, init) =>
      String(input).startsWith('https://ark.cn-beijing.volces.com/api/v3/')
        ? fetch(
            String(input).replace(
              'https://ark.cn-beijing.volces.com/api/v3',
              providers.url,
            ),
            init,
          )
        : String(input).includes('maas.aliyuncs.com')
          ? ali.fetchImpl(input, init)
          : fetch(
              typeof input === 'string'
                ? input.replace(
                    'https://api.deepseek.com',
                    providers.url.replace(/\/v1$/, ''),
                  )
                : input,
              init,
            ),
  })
  const suffix = randomUUID()
  const clientA = await registerClient(url, `${suffix}-a`)
  const clientB = await registerClient(url, `${suffix}-b`)
  const clientC = await registerClient(url, `${suffix}-c`)
  const clientD = await registerClient(url, `${suffix}-d`)
  const request = async (
    client: typeof clientA,
    method: string,
    path: string,
    body?: unknown,
    version?: string,
  ) =>
    fetch(`${url}${path}`, {
      method,
      headers: {
        cookie: client.cookie,
        'X-Expected-User-Id': client.userId,
        origin: url,
        'content-type': 'application/json',
        ...(version ? { 'if-match': `"${version}"` } : {}),
      },
      body: body === undefined ? null : JSON.stringify(body),
    })
  const getSettings = async (client: typeof clientA) =>
    (await request(client, 'GET', '/settings')).json()
  const mutateSettings = async (
    client: typeof clientA,
    method: string,
    path: string,
    body: unknown,
  ) => {
    const current = await getSettings(client)
    const response = await request(
      client,
      method,
      path,
      body,
      String(current.version),
    )
    if (response.status !== 200) assert.fail(await response.text())
    return response.json()
  }
  const createModel = async (
    client: typeof clientA,
    modelId: string,
    apiKey: string,
  ) => {
    const settings = await mutateSettings(client, 'POST', '/settings/models', {
      providerId: 'local',
      providerName: 'Local',
      baseUrl: providers.url,
      apiKey,
      models: [{ modelId, contextWindow: 200000, reasoningLevels: ['high'] }],
    })
    return settings.models.find(
      (model: { modelId: string }) => model.modelId === modelId,
    )
  }
  const setDefault = async (client: typeof clientA, modelEntryId: string) =>
    mutateSettings(client, 'PUT', '/settings/conversation-defaults', {
      modelEntryId,
      reasoningLevel: 'high',
      contextUsageLimit: 200000,
    })
  const createConversation = async (client: typeof clientA) => {
    const response = await request(client, 'POST', '/conversations', {})
    if (response.status !== 201) assert.fail(await response.text())
    return (await response.json()).conversation
  }
  try {
    const added = await mutateSettings(clientD, 'POST', '/settings/models', {
      providerId: 'glm',
      providerName: 'GLM',
      baseUrl: providers.url,
      apiKey: 'fake-key',
      models: [{ modelId: 'glm-5.4', reasoningLevels: ['none'] }],
    })
    const [glm] = added.models
    assert.deepEqual(glm.reasoningLevels, ['low', 'high', 'max'])
    assert.equal(glm.defaultReasoningLevel, 'max')
    assert.equal(added.conversationDefaults.reasoningLevel, 'max')
    assert.equal(
      (await createConversation(clientD)).modelConfig.reasoningLevel,
      'max',
    )
    const unsupported = {
      modelEntryId: glm.id,
      reasoningLevel: 'medium',
      contextUsageLimit: null,
    }
    const rejected = await request(
      clientD,
      'PUT',
      '/settings/conversation-defaults',
      unsupported,
      String(added.version),
    )
    assert.equal(rejected.status, 400)
    assert.equal(
      (
        await request(clientD, 'POST', '/conversations', {
          modelConfig: unsupported,
        })
      ).status,
      400,
    )

    const beforeEmpty = providers.calls.length
    const empty = await request(clientC, 'POST', '/conversations', {})
    assert.equal(empty.status, 409)
    assert.equal(providers.calls.length, beforeEmpty)

    const modelA = await createModel(clientA, 'model-a', 'model-key-a')
    const modelB = await createModel(clientB, 'model-b', 'model-key-b')
    await mutateSettings(clientA, 'PUT', '/settings/web-search', {
      apiKey: 'search-key-a',
    })
    await mutateSettings(clientB, 'PUT', '/settings/web-search', {
      apiKey: 'search-key-b',
    })
    const a1 = await createConversation(clientA)
    const b1 = await createConversation(clientB)
    assert.equal(a1.modelConfig.modelEntryId, modelA.id)
    assert.equal(b1.modelConfig.modelEntryId, modelB.id)

    const modelA2 = await createModel(clientA, 'model-a2', 'model-key-a')
    assert.equal(
      (await getSettings(clientA)).conversationDefaults.modelEntryId,
      modelA.id,
    )
    await setDefault(clientA, modelA2.id)
    assert.equal(
      (await createConversation(clientA)).modelConfig.modelEntryId,
      modelA2.id,
    )

    const users = await pools.db
      .select()
      .from(user)
      .where(inArray(user.email, [clientA.email, clientB.email, clientC.email]))
    const ownerA = {
      userId: users.find(row => row.email === clientA.email)!.id,
      kind: 'member' as const,
      resourceId: users.find(row => row.email === clientA.email)!.id,
    }
    const ownerB = {
      userId: users.find(row => row.email === clientB.email)!.id,
      kind: 'member' as const,
      resourceId: users.find(row => row.email === clientB.email)!.id,
    }
    const ownerC = {
      userId: users.find(row => row.email === clientC.email)!.id,
      kind: 'member' as const,
      resourceId: users.find(row => row.email === clientC.email)!.id,
    }
    assert.ok(server.runtime)
    const runtime = server.runtime
    const beforeMissing = providers.calls.length
    await assert.rejects(runtime.search(ownerC, 'missing'), { status: 409 })
    assert.equal(providers.calls.length, beforeMissing)
    await mutateSettings(clientC, 'POST', '/settings/ai-services', {
      provider: 'bailian',
      speech: false,
      webSearch: true,
      modelIds: [],
      credentials: { shared: { apiKey: 'synthetic', workspaceId: 'test' } },
    })
    assert.equal(
      (await runtime.search(ownerC, 'example')).results[0]?.title,
      'Example',
    )
    assert.equal(providers.calls.length, beforeMissing)
    const boundA = await runtime.bindModel(ownerA, a1.id)
    const boundB = await runtime.bindModel(ownerB, b1.id)
    assert.deepEqual(boundA, {
      modelEntryId: modelA.id,
      connectionId: modelA.connectionId,
      reasoningLevel: 'high',
      contextUsageLimit: 200000,
    })
    assert.deepEqual(boundB, {
      modelEntryId: modelB.id,
      connectionId: modelB.connectionId,
      reasoningLevel: 'high',
      contextUsageLimit: 200000,
    })
    assert.equal(
      (await runtime.bindModel(ownerA, a1.id, modelA2.id)).modelEntryId,
      modelA2.id,
    )
    await assert.rejects(
      runtime.bindModel(ownerC, randomUUID()),
      error => (error as { status?: number }).status === 409,
    )

    await mutateSettings(clientA, 'PUT', `/settings/models/${modelA.id}`, {
      apiKey: 'rotated-key-a',
    })
    const beforeParallel = providers.calls.length
    const runUser = async (
      owner: typeof ownerA,
      threadId: string,
      binding: typeof boundA,
      prompt: string,
      query: string,
      expectedSearchKey: string,
    ) =>
      server.execution.withExecution(owner, threadId, async execution => {
        const requestContext = runtime.requestContext({
          owner,
          binding,
          threadId: execution.threadId,
          generation: execution.generation,
        })
        const [modelResult, searchResult, searchKey] = await Promise.all([
          runtime
            .resolveRequestModel(requestContext)
            .then(model =>
              generateText({ model: model as LanguageModel, prompt }),
            ),
          runtime.search(owner, query),
          runtime.getRequestSearchClient(requestContext),
        ])
        assert.ok(searchKey?.fetchPage)
        assert.ok(!JSON.stringify(searchKey).includes(expectedSearchKey))
        return { modelResult, searchResult }
      })
    const [resultA, resultB] = await Promise.all([
      runUser(ownerA, a1.id, boundA, 'model-a', 'search-a', 'search-key-a'),
      runUser(ownerB, b1.id, boundB, 'model-b', 'search-b', 'search-key-b'),
    ])
    assert.equal(resultA.modelResult.text, 'pong')
    assert.equal(resultB.modelResult.text, 'pong')
    assert.equal(resultA.searchResult.results.length, 1)
    assert.equal(resultB.searchResult.results.length, 1)
    const parallelCalls = providers.calls.slice(beforeParallel)
    const chatCalls = parallelCalls.filter(
      call => call.path === '/v1/chat/completions',
    )
    const searchCalls = parallelCalls.filter(
      call => call.path === '/v1/tools/search',
    )
    assert.deepEqual(chatCalls.map(call => call.authorization).sort(), [
      'Bearer model-key-b',
      'Bearer rotated-key-a',
    ])
    assert.deepEqual(searchCalls.map(call => call.authorization).sort(), [
      'Bearer search-key-a',
      'Bearer search-key-b',
    ])
    assert.equal(providers.fallbackCalls, 0)

    let staleContext!: ReturnType<typeof runtime.requestContext>
    await server.execution.withExecution(ownerA, a1.id, async execution => {
      staleContext = runtime.requestContext({
        owner: ownerA,
        binding: boundA,
        threadId: execution.threadId,
        generation: execution.generation,
      })
      const serialized = JSON.stringify(staleContext)
      assert.equal(serialized.includes(modelA.id), true)
      assert.equal(serialized.includes('rotated-key-a'), false)
      assert.equal(serialized.includes('search-key-a'), false)
      const thread = await server.memory.getThreadById({ threadId: a1.id })
      assert.equal(
        JSON.stringify(thread?.metadata).includes('rotated-key-a'),
        false,
      )
      assert.equal(JSON.stringify(thread?.metadata).includes('baseUrl'), false)
      const config = server.memory.getMergedThreadConfig()
      const titleConfig = config.generateTitle
      const titleModel =
        titleConfig && typeof titleConfig === 'object'
          ? (titleConfig.model as RuntimeModelResolver)
          : undefined
      const observation = config.observationalMemory
      const observationModel =
        observation && typeof observation === 'object'
          ? (observation.model as RuntimeModelResolver)
          : undefined
      if (!titleModel || !observationModel)
        throw new Error('Memory model resolver unavailable')
      await generateText({
        model: (await titleModel({
          requestContext: staleContext,
        })) as LanguageModel,
        prompt: 'title',
      })
      await generateText({
        model: (await observationModel({
          requestContext: staleContext,
        })) as LanguageModel,
        prompt: 'observation',
      })
      const tools = await server.mastra
        .getAgent('personalAssistant')
        .listTools()
      assert.ok(tools.webFetchTool)
      const searchTool = tools.webSearchTool as {
        execute?: (input: unknown, context: unknown) => Promise<unknown>
      }
      if (!searchTool?.execute) throw new Error('Web search tool unavailable')
      const toolResult = await searchTool.execute(
        { query: 'tool-search', count: 1 },
        { requestContext: staleContext } as never,
      )
      assert.equal(JSON.stringify(toolResult).includes('search-result'), true)
    })
    await server.execution.withExecution(ownerA, a1.id, async () => {})
    const beforeStale = providers.calls.length
    await assert.rejects(
      runtime.resolveRequestModel(staleContext),
      error => (error as { status?: number }).status === 409,
    )
    await assert.rejects(
      runtime.getRequestSearchClient(staleContext),
      error => (error as { status?: number }).status === 409,
    )
    assert.equal(providers.calls.length, beforeStale)
    assert.equal(
      server.mastra.getAgent('personalAssistant').name,
      'Personal Assistant',
    )
    const currentA = await getSettings(clientA)
    const deleted = await request(
      clientA,
      'DELETE',
      `/settings/models/${modelA.id}`,
      undefined,
      String(currentA.version),
    )
    assert.equal(deleted.status, 200, await deleted.text())
    const beforeDeleted = providers.calls.length
    await assert.rejects(
      runtime.resolveModel(ownerA, {
        modelEntryId: modelA.id,
        connectionId: modelA.connectionId,
      }),
      error => (error as { status?: number }).status === 409,
    )
    assert.equal(providers.calls.length, beforeDeleted)

    const batch = await mutateSettings(clientC, 'POST', '/settings/models', {
      providerId: 'local',
      providerName: 'Local',
      baseUrl: providers.url,
      apiKey: 'model-key-c',
      models: [
        { modelId: 'first', reasoningLevels: ['max'], contextWindow: 128000 },
        {
          modelId: 'second',
          reasoningLevels: ['high'],
          contextWindow: 1_000_000,
        },
      ],
    })
    const first = batch.models.find(
      (model: { modelId: string }) => model.modelId === 'first',
    )
    const second = batch.models.find(
      (model: { modelId: string }) => model.modelId === 'second',
    )
    assert.deepEqual((await createConversation(clientC)).modelConfig, {
      modelEntryId: first.id,
      reasoningLevel: 'max',
      contextUsageLimit: 128000,
    })
    const config = {
      modelEntryId: second.id,
      reasoningLevel: 'high',
      contextUsageLimit: 1_000_000,
    }
    await mutateSettings(
      clientC,
      'PUT',
      '/settings/conversation-defaults',
      config,
    )
    await createModel(clientC, 'third', 'model-key-c')
    const automatic = { ...config, contextUsageLimit: 200000 }
    assert.deepEqual((await createConversation(clientC)).modelConfig, automatic)
    const explicit = await request(clientC, 'POST', '/conversations', {
      modelConfig: config,
    })
    assert.equal(explicit.status, 201)
    const created = (await explicit.json()).conversation
    assert.deepEqual(created.modelConfig, automatic)
    assert.equal(
      (await runtime.bindModel(ownerC, created.id)).contextUsageLimit,
      200000,
    )

    // 已接入百炼搜索的账号新增方舟模型，显式选择后使用独立凭据。
    const arkModel = 'doubao-seed-2-2-turbo-261215'
    const { settings: mixed } = await mutateSettings(
      clientC,
      'POST',
      '/settings/ai-services',
      {
        provider: 'volcengine',
        speech: false,
        webSearch: false,
        modelIds: [arkModel],
        credentials: { models: { apiKey: 'ark-only' } },
      },
    )
    const ark = mixed.models.find(
      (m: { modelId: string }) => m.modelId === arkModel,
    )
    assert.equal(mixed.searchSettings.active, 'bailian')
    assert.deepEqual(mixed.conversationDefaults, config)
    await mutateSettings(clientC, 'PUT', '/settings/conversation-defaults', {
      modelEntryId: first.id,
      reasoningLevel: 'max',
    })
    assert.equal(
      (await getSettings(clientC)).conversationDefaults.contextUsageLimit,
      1000000,
    )
    const thread = await createConversation(clientC)
    assert.equal(thread.modelConfig.contextUsageLimit, 128000)
    const binding = await runtime.bindModel(ownerC, thread.id, ark.id)
    await server.execution.withExecution(ownerC, thread.id, async execution => {
      const context = runtime.requestContext({
        owner: ownerC,
        binding,
        threadId: execution.threadId,
        generation: execution.generation,
      })
      const model = await runtime.resolveRequestModel(context)
      const reply = streamText({
        model: model as LanguageModel,
        prompt: 'test',
        maxRetries: 0,
      })
      assert.equal(await reply.text, 'reply:' + arkModel)
      assert.equal(providers.calls.at(-1)?.authorization, 'Bearer ark-only')
      assert.equal(
        (await runtime.search(ownerC, 'example')).results[0]?.title,
        'Example',
      )
    })

    // 旧版添加模型后没有保存默认值。
    await pools.db
      .update(userSettings)
      .set({ defaultModelEntryId: null })
      .where(eq(userSettings.userId, clientB.userId))
    assert.equal(
      (await createConversation(clientB)).modelConfig.modelEntryId,
      modelB.id,
    )
    assert.equal(
      (await getSettings(clientB)).conversationDefaults.modelEntryId,
      modelB.id,
    )
  } finally {
    await server.close()
    await providers.close()
    await pools.db
      .delete(user)
      .where(
        inArray(user.email, [
          clientA.email,
          clientB.email,
          clientC.email,
          clientD.email,
        ]),
      )
    await pools.close()
  }
})
