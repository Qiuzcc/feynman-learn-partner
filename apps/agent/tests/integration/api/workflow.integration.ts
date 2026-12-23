import { createTelemetry } from '../../../src/observability/telemetry'
import type { Signal } from '../../../src/observability/operation'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'
import type { KnowledgeDocStep } from '../../../src/schemas/workflows'
import { eq, inArray } from 'drizzle-orm'
import { knowledgeRuns, modelEntries, user } from '../../../src/db/schema'
import type { ModelTestInput } from '../../../src/services/settings/model-connection-tester'
import { prepareBackendDatabase, registerClient } from '../../helpers/backend'
import { createBailianFixture, startProviders } from '../../helpers/providers'
import { startBackend } from '../../../src/api/server'

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>(done => {
    resolve = done
  })
  return { promise, resolve }
}

async function assertStatus(response: Response, expected: number) {
  if (response.status !== expected) assert.fail(await response.text())
  assert.equal(response.status, expected)
}

async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  label: string,
) {
  const deadline = Date.now() + 10000
  while (!(await predicate())) {
    if (Date.now() > deadline) assert.fail(`Timed out waiting for ${label}`)
    await new Promise(resolve => setTimeout(resolve, 25))
  }
}

test('暂停后重启只允许本人恢复一次', async () => {
  const pools = await prepareBackendDatabase()
  const providers = await startProviders()
  const ali = createBailianFixture(providers.url)
  const firstUrl = 'http://127.0.0.1:4221'
  const secondUrl = 'http://127.0.0.1:4222'
  const events: Signal[] = []
  const options = {
    telemetry: createTelemetry(s => events.push(s)),
    pools,
    secret: 'backend-test-secret-at-least-32-characters',
    encryptionKey: randomBytes(32).toString('base64'),
    registrationOpen: true,
    modelTester: async (input: ModelTestInput) =>
      input.models.map(model => ({
        modelId: model.modelId,
        success: true as const,
      })),
    webSearchTester: async () => {},
    runtimeFetch: (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes('maas.aliyuncs.com')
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
  }
  let first = await startBackend({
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
  const getSettings = async (client: typeof clientA, baseURL: string) =>
    (await request(client, baseURL, 'GET', '/settings')).json()
  const mutateSettings = async (
    client: typeof clientA,
    baseURL: string,
    method: string,
    path: string,
    body?: unknown,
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
      body: body === undefined ? null : JSON.stringify(body),
    })
    await assertStatus(response, 200)
    return response.json()
  }
  const createModel = async (
    modelId: string,
    apiKey: string,
    displayName?: string,
  ) => {
    const settings = await mutateSettings(
      clientA,
      firstUrl,
      'POST',
      '/settings/models',
      {
        providerId: 'local',
        providerName: 'Local',
        baseUrl: providers.url,
        apiKey,
        models: [
          {
            modelId,
            displayName,
            contextWindow: 200000,
            reasoningLevels: ['none', 'high', 'xhigh', 'max'],
          },
        ],
      },
    )
    return settings.models.find(
      (model: { modelId: string }) => model.modelId === modelId,
    )
  }
  const setDefault = (modelEntryId: string) =>
    mutateSettings(
      clientA,
      firstUrl,
      'PUT',
      '/settings/conversation-defaults',
      { modelEntryId, reasoningLevel: 'high', contextUsageLimit: 200000 },
    )
  const createConversation = async (withMessage = true) => {
    const response = await request(
      clientA,
      firstUrl,
      'POST',
      '/conversations',
      {},
    )
    await assertStatus(response, 201)
    const conversation = (await response.json()).conversation
    if (!withMessage) return conversation
    const messageId = randomUUID()
    const chat = await request(
      clientA,
      firstUrl,
      'POST',
      '/chat/personalAssistant',
      {
        messages: [
          {
            id: messageId,
            role: 'user',
            parts: [{ type: 'text', text: '生成本轮知识文档' }],
          },
        ],
        memory: { thread: conversation.id },
      },
    )
    await assertStatus(chat, 200)
    await chat.text()
    return conversation
  }
  const start = async (threadId: string) => {
    const response = await request(
      clientA,
      firstUrl,
      'POST',
      '/knowledge-docs/runs',
      { threadId },
    )
    await assertStatus(response, 201)
    return (await response.json()).runId as string
  }
  const getRun = async (
    runId: string,
    client = clientA,
    baseURL = firstUrl,
  ) => {
    const response = await request(
      client,
      baseURL,
      'GET',
      `/knowledge-docs/runs/${runId}`,
    )
    await assertStatus(response, 200)
    return (await response.json()).run
  }
  const waitRun = async (runId: string, predicate: (run: any) => boolean) => {
    let last: any
    try {
      await waitFor(async () => {
        last = await getRun(runId)
        return predicate(last)
      }, `run ${runId}`)
    } catch (error) {
      assert.fail(
        `Run ${runId} did not reach expected state: ${JSON.stringify(last)}; ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }
  const send = (threadId: string, replaceFromMessageId?: string) =>
    request(clientA, secondUrl, 'POST', '/chat/personalAssistant', {
      memory: { thread: threadId },
      replaceFromMessageId,
      messages: [
        {
          id: randomUUID(),
          role: 'user',
          parts: [{ type: 'text', text: '继续会话' }],
        },
      ],
    })
  const create = (threadId: string, url = firstUrl) =>
    request(clientA, url, 'POST', '/knowledge-docs/runs', { threadId })
  const assertLocked = async (threadId: string) => {
    const messages = async () =>
      (
        await (
          await request(
            clientA,
            firstUrl,
            'GET',
            `/conversations/${threadId}/messages`,
          )
        ).json()
      ).messages
    const before = await messages()
    await assertStatus(await send(threadId), 409)
    await assertStatus(
      await send(
        threadId,
        before.findLast((m: { role: string }) => m.role === 'user').id,
      ),
      409,
    )
    await assertStatus(await create(threadId, secondUrl), 409)
    assert.deepEqual(await messages(), before)
  }
  const assertUnlocked = async (threadId: string) => {
    const response = await send(threadId)
    await assertStatus(response, 200)
    await response.text()
  }
  let releaseGate = () => {}
  try {
    await mutateSettings(clientA, firstUrl, 'POST', '/settings/ai-services', {
      provider: 'bailian',
      modelIds: ['qwen3.8-flash'],
      speech: false,
      webSearch: true,
      credentials: { shared: { apiKey: 'synthetic', workspaceId: 'test' } },
    })
    const aliThread = await createConversation()
    const aliRun = await start(aliThread.id)
    await waitRun(
      aliRun,
      r => r.status === 'suspended' && r.stage === 'outline',
    )
    assert(providers.calls.some(c => c.body.model === 'qwen3.8-flash'))
    assert(ali.calls.every(c => c.host === 'test.cn-beijing.maas.aliyuncs.com'))
    await request(
      clientA,
      firstUrl,
      'POST',
      '/knowledge-docs/runs/' + aliRun + '/cancel',
      { discardDraft: true },
    )
    const modelA = await createModel('workflow-model-a', 'workflow-key-a')
    await setDefault(modelA.id)
    const a1 = await createConversation()
    const a2 = await createConversation()
    const a3 = await createConversation()
    const a4 = await createConversation(false)
    const a5 = await createConversation()
    const history = await request(
      clientA,
      firstUrl,
      'GET',
      `/conversations/${a1.id}/messages`,
    )
    await assertStatus(history, 200)
    const lastReply = (await history.json()).messages.at(-1)
    assert.equal(lastReply.role, 'assistant')

    assert.equal(
      (
        await request(clientA, firstUrl, 'POST', '/knowledge-docs/runs', {
          threadId: a1.id,
          resourceId: clientA.email,
        })
      ).status,
      400,
    )
    assert.equal(
      (
        await request(
          clientB,
          secondUrl,
          'GET',
          `/knowledge-docs/runs/${randomUUID()}`,
        )
      ).status,
      404,
    )

    const planner = await createModel(
      'workflow-planner',
      'workflow-key-planner',
      '大纲模型',
    )
    const writer = await createModel('workflow-writer', 'workflow-key-writer')
    const workflowPath = '/settings/workflow-models'
    await mutateSettings(clientA, firstUrl, 'PUT', workflowPath, {
      mode: 'custom',
      outline: { modelEntryId: planner.id, reasoningLevel: 'max' },
      document: { modelEntryId: writer.id, reasoningLevel: 'xhigh' },
    })
    const lastGeneration = () =>
      providers.calls.findLast(
        call => call.path === '/v1/chat/completions' && !call.body.stream,
      )!.body
    const startGate = deferred()
    releaseGate = startGate.resolve
    providers.setChatGate(startGate.promise)
    const beforeOutline = providers.completionCalls
    const runId = await start(a1.id)
    await waitFor(
      () => providers.completionCalls > beforeOutline,
      'outline generation',
    )
    const generatingOutline = await getRun(runId)
    const generationModels = {
      outline: { name: '大纲模型', reasoningLevel: 'max' },
      document: { name: 'workflow-writer', reasoningLevel: 'xhigh' },
    }
    assert.equal(
      generatingOutline.steps.find(
        (step: KnowledgeDocStep) => step.status === 'running',
      )?.id,
      'generate-outline',
    )
    assert.deepEqual(generatingOutline.generationModels, generationModels)
    const chatConflict = await request(
      clientA,
      firstUrl,
      'POST',
      '/chat/personalAssistant',
      {
        messages: [
          {
            id: randomUUID(),
            role: 'user',
            parts: [{ type: 'text', text: '不应与生成并行' }],
          },
        ],
        memory: { thread: a1.id },
      },
    )
    assert.equal(chatConflict.status, 409)
    releaseGate()
    providers.setChatGate()
    await waitRun(
      runId,
      run => run.status === 'suspended' && run.stage === 'outline',
    )
    const suspended = await getRun(runId)
    assert.deepEqual(suspended.generationModels, generationModels)
    assert.equal(suspended.anchorMessageId, lastReply.id)
    assert.equal(suspended.hasAnchor, true)
    assert.equal(suspended.draft, null)
    assert.equal(suspended.outline.includes('workflow-planner'), true)
    assert.equal(JSON.stringify(suspended).includes('workflow-key-a'), false)

    assert.equal(lastGeneration().reasoning_effort, 'max')
    await mutateSettings(clientA, firstUrl, 'PUT', workflowPath, {
      mode: 'follow',
    })
    await first.close()
    first = await startBackend({
      ...options,
      baseURL: firstUrl,
      origins: [firstUrl],
    })
    await assertLocked(a1.id)
    await assertUnlocked(a2.id)
    const draft = await request(
      clientA,
      firstUrl,
      'PATCH',
      `/knowledge-docs/runs/${runId}/draft`,
      { content: '用户审定大纲' },
    )
    await assertStatus(draft, 204)
    assert.equal((await getRun(runId)).draft, '用户审定大纲')
    assert.equal(
      (
        await request(
          clientA,
          firstUrl,
          'POST',
          `/knowledge-docs/runs/${runId}/resume`,
          { outline: 'a', document: 'b' },
        )
      ).status,
      400,
    )

    const resumeGate = deferred()
    releaseGate = resumeGate.resolve
    providers.setChatGate(resumeGate.promise)
    const beforeDocument = providers.completionCalls
    const resumed = await request(
      clientA,
      firstUrl,
      'POST',
      `/knowledge-docs/runs/${runId}/resume`,
      { outline: '用户审定大纲' },
    )
    await assertStatus(resumed, 202)
    await waitFor(
      () => providers.completionCalls > beforeDocument,
      'document generation',
    )
    const generatingDocument = await getRun(runId)
    assert.equal(
      generatingDocument.steps.find(
        (step: KnowledgeDocStep) => step.status === 'running',
      )?.id,
      'generate-document',
    )
    assert.deepEqual(generatingDocument.generationModels, generationModels)
    const conflict = await request(
      clientA,
      secondUrl,
      'POST',
      `/knowledge-docs/runs/${runId}/resume`,
      { outline: '用户审定大纲' },
    )
    assert.equal(conflict.status, 409)
    releaseGate()
    providers.setChatGate()
    await waitRun(
      runId,
      run => run.status === 'suspended' && run.stage === 'document',
    )
    await assertLocked(a1.id)
    assert.equal(lastGeneration().model, 'workflow-writer')
    assert.equal(lastGeneration().reasoning_effort, 'xhigh')
    const documentResume = await request(
      clientA,
      firstUrl,
      'POST',
      `/knowledge-docs/runs/${runId}/resume`,
      { document: '用户审定正文' },
    )
    await assertStatus(documentResume, 202)
    await waitRun(
      runId,
      run => run.status === 'success' && run.stage === 'saved',
    )
    const saved = await getRun(runId)
    const completed = () =>
      events.filter(
        e => e.operation === 'document.generate' && e.outcome === 'succeeded',
      )
    assert.equal(completed().length, 1)
    assert.ok(!JSON.stringify(completed()).includes(runId))
    assert.equal(saved.result.documentId.length > 0, true)
    const cancel = (id: string, discardDraft = false, client = clientA) =>
      request(client, secondUrl, 'POST', `/knowledge-docs/runs/${id}/cancel`, {
        discardDraft,
      })
    const alreadySaved = await cancel(runId)
    await assertStatus(alreadySaved, 200)
    assert.deepEqual((await alreadySaved.json()).run.result, saved.result)

    await assertUnlocked(a1.id)
    // 已有会话的模型和强度都与新会话默认值不同。
    await setDefault(writer.id)
    await assertStatus(
      await request(
        clientA,
        firstUrl,
        'PUT',
        `/conversations/${a2.id}/model-config`,
        {
          modelEntryId: modelA.id,
          reasoningLevel: 'max',
          contextUsageLimit: 200000,
        },
      ),
      200,
    )
    const concurrent = await Promise.all([
      create(a2.id),
      create(a2.id, secondUrl),
    ])
    assert.deepEqual(concurrent.map(r => r.status).sort(), [201, 409])
    const cancelledId = (await concurrent.find(r => r.status === 201)!.json())
      .runId
    assert.equal(
      (
        await (
          await request(
            clientA,
            firstUrl,
            'GET',
            `/knowledge-docs/runs?threadId=${a2.id}`,
          )
        ).json()
      ).runs.length,
      1,
    )
    await waitRun(cancelledId, run => run.status === 'suspended')
    assert.equal(lastGeneration().model, 'workflow-model-a')
    assert.equal(lastGeneration().reasoning_effort, 'max')
    const anchor = (await getRun(cancelledId)).anchorMessageId
    const path = `/knowledge-docs/runs/${cancelledId}`
    await assertStatus(await cancel(cancelledId, true, clientB), 404)
    await assertStatus(
      await request(clientA, firstUrl, 'PATCH', path + '/draft', {
        content: '我的草稿',
      }),
      204,
    )
    const conflictDraft = await cancel(cancelledId)
    assert.equal(conflictDraft.status, 409)
    assert.equal(
      (await conflictDraft.json()).code,
      'DRAFT_CONFIRMATION_REQUIRED',
    )
    assert.equal((await getRun(cancelledId)).draft, '我的草稿')
    await assertStatus(await cancel(cancelledId, true), 200)
    const discarded = (await (await cancel(cancelledId)).json()).run
    assert.equal(completed().length, 1)
    assert.ok(
      events.some(
        e => e.operation === 'document.generate' && e.outcome === 'cancelled',
      ),
    )
    assert.equal(discarded.status, 'cancelled')
    assert.equal(discarded.anchorMessageId, anchor)
    assert.equal(discarded.draft, null)
    assert.equal(
      (await first.memory.getThreadById({ threadId: a2.id }))?.metadata
        ?.knowledgeDocDraft,
      null,
    )
    await assertStatus(
      await request(clientA, firstUrl, 'PATCH', path + '/draft', {
        content: '迟到的草稿',
      }),
      409,
    )
    await assertStatus(
      await request(clientA, firstUrl, 'POST', path + '/resume', {
        outline: '迟到的确认',
      }),
      409,
    )

    await assertUnlocked(a2.id)
    const stopGate = deferred()
    releaseGate = stopGate.resolve
    providers.setChatGate(stopGate.promise)
    const beforeStop = providers.completionCalls
    const stoppedId = await start(a2.id)
    await waitFor(
      () => providers.completionCalls > beforeStop,
      'model request before cancellation',
    )
    const followedModel = { name: modelA.modelId, reasoningLevel: 'max' }
    assert.deepEqual((await getRun(stoppedId)).generationModels, {
      outline: followedModel,
      document: followedModel,
    })
    const stopping = await cancel(stoppedId)
    assert.ok([200, 202].includes(stopping.status))
    await waitRun(stoppedId, run => run.status === 'cancelled')
    await waitFor(
      () => providers.abortedCompletions > 0,
      'cancelled provider request',
    )
    releaseGate()
    providers.setChatGate()
    assert.equal((await getRun(stoppedId)).result, null)
    const interrupted = await start(a2.id)
    await waitRun(interrupted, run => run.status === 'suspended')
    // 等待后台任务完成清理，否则它会立即处理模拟的取消请求，无法覆盖重启恢复。
    await waitFor(
      async () =>
        !(await first.workflows.getRunOwnership({ runId: a2.id }))?.live,
      'suspended execution released',
    )
    await pools.db
      .update(knowledgeRuns)
      .set({ status: 'cancelling' })
      .where(eq(knowledgeRuns.id, interrupted))

    const snapshot = await first.workflows.getWorkflowRunById({
      runId,
      workflowName: 'knowledge-doc',
    })
    assert.equal(JSON.stringify(snapshot).includes('workflow-key-a'), false)

    await assertLocked(a2.id)
    await first.workflows.deleteWorkflowRunById({
      runId,
      workflowName: 'knowledge-doc',
    })
    await first.close()
    first = await startBackend({
      ...options,
      baseURL: firstUrl,
      origins: [firstUrl],
    })
    await waitRun(interrupted, run => run.status === 'cancelled')
    assert.equal((await getRun(stoppedId)).status, 'cancelled')
    const savedWithoutSnapshot = await getRun(runId)
    assert.equal(savedWithoutSnapshot.status, 'success')
    assert.equal(savedWithoutSnapshot.anchorMessageId, lastReply.id)
    assert.equal(savedWithoutSnapshot.stage, 'saved')
    assert.equal(
      savedWithoutSnapshot.result.documentId,
      saved.result.documentId,
    )
    const documents = await (
      await request(clientA, firstUrl, 'GET', '/knowledge-docs')
    ).json()
    assert.equal(documents.documents.length, 1)
    const documentDetail = await (
      await request(
        clientA,
        firstUrl,
        'POST',
        `/knowledge-docs/${documents.documents[0].id}/visit`,
        {},
      )
    ).json()
    assert.equal(documentDetail.document.content.includes('用户审定正文'), true)
    await assertStatus(
      await request(
        clientA,
        firstUrl,
        'DELETE',
        `/knowledge-docs/${documents.documents[0].id}`,
      ),
      204,
    )
    assert.equal(
      (
        await request(
          clientA,
          firstUrl,
          'POST',
          `/knowledge-docs/runs/${runId}/resume`,
          { outline: '用户审定大纲' },
        )
      ).status,
      409,
    )
    assert.equal(
      (
        await (
          await request(clientA, firstUrl, 'GET', '/knowledge-docs')
        ).json()
      ).documents.length,
      0,
    )

    const lostRunId = await start(a2.id)
    await waitRun(lostRunId, run => run.status === 'suspended')
    await first.workflows.deleteWorkflowRunById({
      runId: lostRunId,
      workflowName: 'knowledge-doc',
    })
    await first.close()
    first = await startBackend({
      ...options,
      baseURL: firstUrl,
      origins: [firstUrl],
    })
    assert.equal((await getRun(lostRunId)).status, 'failed')
    assert.equal(
      (
        await request(
          clientA,
          firstUrl,
          'POST',
          `/knowledge-docs/runs/${lostRunId}/resume`,
          { outline: '旧步骤' },
        )
      ).status,
      409,
    )

    await assertUnlocked(a2.id)
    const emptyRunId = await start(a4.id)
    await waitRun(emptyRunId, run => run.status === 'failed')
    assert.equal((await getRun(emptyRunId)).anchorMessageId, null)

    const legacy = await start(a3.id)
    await waitRun(legacy, run => run.status === 'suspended')
    await waitFor(
      async () =>
        !(await first.workflows.getRunOwnership({ runId: a3.id }))?.live,
      'legacy execution released',
    )
    await pools.db
      .update(knowledgeRuns)
      .set({
        documentModelEntryId: null,
        documentConnectionId: null,
        documentReasoningLevel: null,
        outlineReasoningLevel: null,
      })
      .where(eq(knowledgeRuns.id, legacy))
    assert.deepEqual((await getRun(legacy)).generationModels?.document, {
      name: modelA.modelId,
    })
    await assertStatus(
      await request(
        clientA,
        firstUrl,
        'POST',
        `/knowledge-docs/runs/${legacy}/resume`,
        { outline: '旧任务' },
      ),
      202,
    )
    await waitRun(
      legacy,
      run => run.stage === 'document' && run.status === 'suspended',
    )
    assert.equal(lastGeneration().model, 'workflow-model-a')
    assert.equal(lastGeneration().reasoning_effort, undefined)
    await waitFor(
      async () =>
        !(await first.workflows.getRunOwnership({ runId: a3.id }))?.live,
      'legacy document released',
    )
    await assertStatus(await cancel(legacy, true), 200)

    await mutateSettings(clientA, firstUrl, 'PUT', workflowPath, {
      mode: 'custom',
      outline: { modelEntryId: planner.id, reasoningLevel: 'high' },
      document: { modelEntryId: modelA.id, reasoningLevel: 'max' },
    })
    const invalidRunId = await start(a3.id)
    await waitRun(invalidRunId, run => run.status === 'suspended')
    await mutateSettings(clientA, firstUrl, 'PUT', workflowPath, {
      mode: 'follow',
    })
    const activeGate = deferred()
    releaseGate = activeGate.resolve
    providers.setChatGate(activeGate.promise)
    const beforeStart = providers.completionCalls
    const activeRunId = await start(a5.id)
    await waitFor(
      () => providers.completionCalls > beforeStart,
      'active workflow model call',
    )
    const modelB = await createModel('workflow-model-b', 'workflow-key-b')
    await setDefault(modelB.id)
    await mutateSettings(
      clientA,
      firstUrl,
      'DELETE',
      `/settings/models/${modelA.id}`,
    )
    releaseGate()
    providers.setChatGate()
    let activeSnapshot: any
    try {
      await waitFor(async () => {
        activeSnapshot = await first.workflows.getWorkflowRunById({
          runId: activeRunId,
          workflowName: 'knowledge-doc',
        })
        return activeSnapshot?.snapshot?.status === 'suspended'
      }, 'active workflow suspension')
    } catch (error) {
      assert.fail(
        `Active workflow did not suspend: ${activeSnapshot?.snapshot?.status ?? 'missing'}; ${error instanceof Error ? error.message : String(error)}`,
      )
    }
    assert.equal((await getRun(invalidRunId)).status, 'failed')
    assert.equal((await getRun(activeRunId)).status, 'failed')
    const invalidResume = await request(
      clientA,
      firstUrl,
      'POST',
      `/knowledge-docs/runs/${invalidRunId}/resume`,
      { outline: '不可恢复' },
    )
    await assertStatus(invalidResume, 409)
    const invalid = await invalidResume.json()

    await assertStatus(
      await request(
        clientA,
        firstUrl,
        'PUT',
        `/conversations/${a2.id}/model-config`,
        {
          modelEntryId: writer.id,
          reasoningLevel: 'max',
          contextUsageLimit: 200000,
        },
      ),
      200,
    )
    // Simulate a provider withdrawing a capability after the conversation was saved.
    await pools.db
      .update(modelEntries)
      .set({ reasoningLevels: '["high"]' })
      .where(eq(modelEntries.id, writer.id))
    const staleLevel = await create(a2.id)
    assert.equal(invalid.code, 'MODEL_REFERENCE_INVALID')
    await assertStatus(staleLevel, 409)
    assert.equal((await getRun(invalidRunId)).error, invalid.error)
    await assertStatus(
      await request(clientA, firstUrl, 'DELETE', `/conversations/${a3.id}`),
      204,
    )
    await assertStatus(
      await request(clientA, firstUrl, 'DELETE', `/conversations/${a5.id}`),
      204,
    )

    const list = await (
      await request(
        clientA,
        firstUrl,
        'GET',
        `/knowledge-docs/runs?threadId=${a1.id}`,
      )
    ).json()
    assert.equal(
      list.runs.some((run: { runId: string }) => run.runId === runId),
      true,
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
