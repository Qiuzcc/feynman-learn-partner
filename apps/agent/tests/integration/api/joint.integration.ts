import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer as createNetServer } from 'node:net'
import test from 'node:test'
import { inArray } from 'drizzle-orm'
import { createPostgresStorage } from '../../../src/mastra/storage/postgres'
import { user } from '../../../src/db/schema'
import { databaseEnv } from '../../helpers/postgres'
import type { ModelTestInput } from '../../../src/services/settings/model-connection-tester'
import {
  prepareBackendDatabase,
  registerClient,
  startDatabaseProxy,
} from '../../helpers/backend'
import { startProviders } from '../../helpers/providers'

type Client = Awaited<ReturnType<typeof registerClient>>

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>(done => {
    resolve = done
  })
  return { promise, resolve }
}

async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  label: string,
  timeoutMs = 15000,
) {
  const deadline = Date.now() + timeoutMs
  while (!(await predicate())) {
    if (Date.now() > deadline) assert.fail(`Timed out waiting for ${label}`)
    await new Promise(resolve => setTimeout(resolve, 25))
  }
}

async function assertStatus(response: Response, expected: number) {
  if (response.status !== expected) assert.fail(await response.text())
  assert.equal(response.status, expected)
}

function streamEvents(raw: string) {
  return raw
    .split('\n')
    .filter(line => line.startsWith('data: {'))
    .map(line => JSON.parse(line.slice(6)) as { type: string; delta?: string })
}

function streamText(raw: string): string {
  return streamEvents(raw)
    .filter(event => event.type === 'text-delta')
    .map(event => event.delta)
    .join('')
}

async function freePort(): Promise<number> {
  const server = createNetServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string')
    throw new Error('Test port unavailable')
  await new Promise<void>((resolve, reject) =>
    server.close(error => (error ? reject(error) : resolve())),
  )
  return address.port
}

function spawnBackend(env: NodeJS.ProcessEnv) {
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/main.ts'], {
    cwd: new URL('../../../', import.meta.url),
    env: { ...process.env, ...env, NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout.on('data', chunk => {
    output = (output + chunk.toString()).slice(-65536)
  })
  child.stderr.on('data', chunk => {
    output = (output + chunk.toString()).slice(-65536)
  })
  return { child, output: () => output }
}

async function readyBackend(
  process: ReturnType<typeof spawnBackend>,
  url: string,
) {
  await waitFor(async () => {
    if (process.child.exitCode !== null || process.child.signalCode !== null)
      assert.fail(`Backend process exited before ready: ${process.output()}`)
    try {
      return (await fetch(`${url}/identity`)).status === 401
    } catch {
      return false
    }
  }, `backend ${url}`)
}

async function stopBackend(
  process: ReturnType<typeof spawnBackend>,
  timeoutMs = 10000,
) {
  if (process.child.exitCode !== null || process.child.signalCode !== null)
    return
  const exited = once(process.child, 'exit')
  process.child.kill('SIGTERM')
  const timer = setTimeout(() => process.child.kill('SIGKILL'), timeoutMs)
  await exited
  clearTimeout(timer)
}

test('两个独立进程贯通真实登录到文档恢复', async () => {
  const pools = await prepareBackendDatabase()
  const providers = await startProviders()
  const proxy = await startDatabaseProxy(databaseEnv.OBSERVABILITY_DATABASE_URL)
  const firstUrl = `http://127.0.0.1:${await freePort()}`
  const secondUrl = `http://127.0.0.1:${await freePort()}`
  const encryptionKey = randomBytes(32).toString('base64')
  const secretMarker = 'joint-secret-marker'
  const env = {
    DATABASE_URL: databaseEnv.DATABASE_URL,
    OBSERVABILITY_DATABASE_URL: proxy.url,
    BACKEND_SECRET: 'backend-test-secret-at-least-32-characters',
    BACKEND_ENCRYPTION_KEY: encryptionKey,
    BACKEND_REGISTRATION_OPEN: 'true',
    BACKEND_DEEPSEEK_BASE_URL: providers.url.replace(/\/v1$/, ''),
  }
  let first = spawnBackend({
    ...env,
    BACKEND_BASE_URL: firstUrl,
    BACKEND_ORIGINS: firstUrl,
  })
  const second = spawnBackend({
    ...env,
    BACKEND_BASE_URL: secondUrl,
    BACKEND_ORIGINS: secondUrl,
  })
  const suffix = randomUUID()
  let clientA: Awaited<ReturnType<typeof registerClient>> | undefined
  let clientB: Awaited<ReturnType<typeof registerClient>> | undefined
  let releaseGate = () => {}
  try {
    await Promise.all([
      readyBackend(first, firstUrl),
      readyBackend(second, secondUrl),
    ])
    await pools.observabilityPool.query(
      'TRUNCATE mastra.mastra_span_events, mastra.mastra_metric_events, mastra.mastra_log_events',
    )
    proxy.setEnabled(false)
    await new Promise(resolve => setTimeout(resolve, 500))

    clientA = await registerClient(firstUrl, `${suffix}-a`)
    clientB = await registerClient(secondUrl, `${suffix}-b`)
    const request = async (
      client: Client,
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
    const getSettings = async (client: Client, baseURL: string) =>
      (await request(client, baseURL, 'GET', '/settings')).json()
    const mutateSettings = async (
      client: Client,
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
      client: Client,
      baseURL: string,
      modelId: string,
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
          apiKey: secretMarker,
          models: [
            { modelId, contextWindow: 200000, reasoningLevels: ['high'] },
          ],
        },
      )
      return settings.models.find(
        (model: { modelId: string }) => model.modelId === modelId,
      )
    }
    const createConversation = async (client: Client, baseURL: string) => {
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
    const chat = (
      client: Client,
      baseURL: string,
      threadId: string,
      text: string,
    ) =>
      request(client, baseURL, 'POST', '/chat/personalAssistant', {
        messages: [
          { id: randomUUID(), role: 'user', parts: [{ type: 'text', text }] },
        ],
        memory: { thread: threadId },
      })
    const getRun = async (runId: string) => {
      const response = await request(
        clientA!,
        firstUrl,
        'GET',
        `/knowledge-docs/runs/${runId}`,
      )
      await assertStatus(response, 200)
      return (await response.json()).run
    }

    const modelA = await createModel(clientA, firstUrl, 'joint-model-a')
    const modelB = await createModel(clientB, secondUrl, 'joint-model-b')
    await mutateSettings(
      clientA,
      firstUrl,
      'PUT',
      '/settings/conversation-defaults',
      {
        modelEntryId: modelA.id,
        reasoningLevel: 'high',
        contextUsageLimit: 200000,
      },
    )
    await mutateSettings(
      clientB,
      secondUrl,
      'PUT',
      '/settings/conversation-defaults',
      {
        modelEntryId: modelB.id,
        reasoningLevel: 'high',
        contextUsageLimit: 200000,
      },
    )
    await mutateSettings(clientA, firstUrl, 'PUT', '/settings/web-search', {
      apiKey: secretMarker,
    })
    const a1 = await createConversation(clientA, firstUrl)
    const a2 = await createConversation(clientA, firstUrl)
    const a3 = await createConversation(clientA, firstUrl)
    const a4 = await createConversation(clientA, firstUrl)
    const b1 = await createConversation(clientB, secondUrl)

    const gate = deferred()
    releaseGate = gate.resolve
    providers.setChatGate(gate.promise)
    const [streamA, streamB] = await Promise.all([
      chat(clientA, firstUrl, a1.id, 'overlap-a'),
      chat(clientB, secondUrl, b1.id, 'overlap-b'),
    ])
    await waitFor(
      () => providers.active === 2,
      'cross-process provider overlap',
    )
    const overlap = providers.maxActive >= 2
    releaseGate()
    providers.setChatGate()
    const [textA, textB] = await Promise.all([streamA.text(), streamB.text()])
    assert.equal(streamText(textA).includes('reply:joint-model-a'), true)
    assert.equal(streamText(textA).includes('reply:joint-model-b'), false)
    assert.equal(streamText(textB).includes('reply:joint-model-b'), true)
    assert.equal(streamText(textB).includes('reply:joint-model-a'), false)

    const searchCallsBefore = providers.calls.filter(
      call => call.path === '/v1/tools/search',
    ).length
    const searchStream = await chat(
      clientA,
      firstUrl,
      a2.id,
      'joint-search-and-memory',
    )
    await assertStatus(searchStream, 200)
    const searchRaw = await searchStream.text()
    const storage = createPostgresStorage(pools)
    const memory = await storage.getStore('memory')
    assert.ok(memory)
    const resource = await memory.getResourceById({
      resourceId: clientA.userId,
    })
    assert.equal(
      JSON.parse(resource?.workingMemory ?? '{}').name,
      'joint-private-name',
    )
    assert.doesNotMatch(
      searchRaw,
      /updateWorkingMemory|call-joint-memory|joint-private-name/,
    )
    assert.match(searchRaw, /webSearchTool/)
    assert.equal(streamText(searchRaw), 'reply:joint-model-a')
    assert.deepEqual(
      streamEvents(searchRaw)
        .filter(
          event =>
            event.type.startsWith('reasoning-') ||
            event.type === 'tool-output-available' ||
            event.type === 'text-start',
        )
        .map(({ type, delta }) => (type === 'reasoning-delta' ? delta : type)),
      [
        'reasoning-start',
        'before-search',
        'reasoning-end',
        'tool-output-available',
        'reasoning-start',
        'after-search',
        'reasoning-end',
        'text-start',
      ],
      '实时回复应在搜索前后分别转发完整的思考事件，再开始正文',
    )
    assert.equal(
      providers.calls.filter(call => call.path === '/v1/tools/search').length >
        searchCallsBefore,
      true,
    )

    const startResponse = await request(
      clientA,
      firstUrl,
      'POST',
      '/knowledge-docs/runs',
      { threadId: a1.id },
    )
    await assertStatus(startResponse, 201)
    const runId = (await startResponse.json()).runId
    // 工作流先持久化暂停状态，再释放线程执行权。等两者都完成后才发一次恢复请求。
    const workflows = await storage.getStore('workflows')
    assert.ok(workflows)
    const waitForStage = (stage: 'outline' | 'document') =>
      waitFor(
        async () => {
          const run = await getRun(runId)
          return (
            run.status === 'suspended' &&
            run.stage === stage &&
            !(await workflows.getRunOwnership({ runId: a1.id }))?.live
          )
        },
        'workflow ' + stage + ' released',
      )
    await waitForStage('outline')
    await assertStatus(
      await request(
        clientA,
        firstUrl,
        'POST',
        `/knowledge-docs/runs/${runId}/resume`,
        { outline: '联合验收大纲' },
      ),
      202,
    )
    await waitForStage('document')
    await assertStatus(
      await request(
        clientA,
        secondUrl,
        'POST',
        `/knowledge-docs/runs/${runId}/resume`,
        { document: '# 联合验收文档\n\n正文' },
      ),
      202,
    )
    await waitFor(
      async () => (await getRun(runId)).status === 'success',
      'workflow saved',
    )
    const savedRun = await getRun(runId)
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
    assert.equal(documentDetail.document.content.includes('联合验收文档'), true)

    const ownerA = (
      await (await request(clientA, firstUrl, 'GET', '/identity')).json()
    ).userId
    const ownerB = (
      await (await request(clientB, secondUrl, 'GET', '/identity')).json()
    ).userId
    const crossOwnerResponses = [
      await request(clientB, secondUrl, 'GET', `/conversations/${a1.id}`),
      await request(
        clientB,
        secondUrl,
        'GET',
        `/conversations/${a1.id}/messages`,
      ),
      await chat(clientB, secondUrl, a1.id, 'cross-owner'),
      await request(clientB, secondUrl, 'GET', `/knowledge-docs/runs/${runId}`),
      await request(
        clientB,
        secondUrl,
        'GET',
        `/knowledge-docs/runs?threadId=${a1.id}`,
      ),
      await request(
        clientB,
        secondUrl,
        'POST',
        `/knowledge-docs/${documents.documents[0].id}/visit`,
        {},
      ),
    ]
    const crossOwnerSuccesses = crossOwnerResponses.filter(
      response => response.status >= 200 && response.status < 300,
    ).length
    assert.equal(crossOwnerSuccesses, 0)
    const messages = await pools.appPool.query(
      'SELECT "thread_id" AS thread, "resourceId" AS resource, count(*)::int AS count FROM mastra.mastra_messages WHERE "thread_id" = ANY($1::text[]) GROUP BY "thread_id", "resourceId"',
      [[a1.id, a2.id, b1.id]],
    )
    assert.equal(messages.rows.length, 3)
    for (const row of messages.rows)
      assert.equal(row.resource, row.thread === b1.id ? ownerB : ownerA)

    proxy.setEnabled(true)
    await new Promise(resolve => setTimeout(resolve, 3000))
    const recovered = await chat(clientA, firstUrl, a2.id, 'recovered')
    await assertStatus(recovered, 200)
    assert.equal(
      streamText(await recovered.text()).includes('reply:joint-model-a'),
      true,
    )
    const emptyRun = await request(
      clientA,
      firstUrl,
      'POST',
      '/knowledge-docs/runs',
      { threadId: a3.id },
    )
    await assertStatus(emptyRun, 201)
    const emptyRunId = (await emptyRun.json()).runId
    await waitFor(
      async () => (await getRun(emptyRunId)).status === 'failed',
      'observability log signal',
    )

    await waitFor(async () => {
      const result = await pools.observabilityPool.query(`SELECT
        EXISTS (SELECT 1 FROM mastra.mastra_span_events) AS traces,
        EXISTS (SELECT 1 FROM mastra.mastra_metric_events) AS metrics,
        EXISTS (SELECT 1 FROM mastra.mastra_log_events) AS logs`)
      return (
        result.rows[0].traces && result.rows[0].metrics && result.rows[0].logs
      )
    }, 'observability signals')
    const signalResult = await pools.observabilityPool.query(`SELECT
      EXISTS (SELECT 1 FROM mastra.mastra_span_events) AS traces,
      EXISTS (SELECT 1 FROM mastra.mastra_metric_events) AS metrics,
      EXISTS (SELECT 1 FROM mastra.mastra_log_events) AS logs`)
    const signals = (['traces', 'metrics', 'logs'] as const).filter(
      signal => signalResult.rows[0][signal],
    )

    const settingsText = JSON.stringify(await getSettings(clientA, firstUrl))
    const runText = JSON.stringify(savedRun)
    const encrypted = await pools.appPool.query(
      'SELECT encrypted_api_key AS value FROM app.model_connections WHERE user_id = ANY($1::text[]) UNION ALL SELECT encrypted_api_key FROM app.web_search_settings WHERE user_id = ANY($1::text[])',
      [[ownerA, ownerB]],
    )
    const snapshots = await pools.appPool.query(
      'SELECT snapshot::text AS value FROM mastra.mastra_workflow_snapshot',
    )
    const observabilityPayloads: string[] = []
    for (const table of [
      'mastra_span_events',
      'mastra_metric_events',
      'mastra_log_events',
    ]) {
      const rows = await pools.observabilityPool.query(
        `SELECT row_to_json(row)::text AS value FROM mastra.${table} AS row LIMIT 100`,
      )
      observabilityPayloads.push(
        ...rows.rows.map((row: { value: string }) => row.value),
      )
    }
    const secretMarkerDetected = [
      settingsText,
      runText,
      ...encrypted.rows.map((row: { value: string | null }) => row.value ?? ''),
      ...snapshots.rows.map((row: { value: string }) => row.value),
      ...observabilityPayloads,
    ].some(value => value.includes(secretMarker))

    const failedEnv = {
      ...env,
      DATABASE_URL: 'postgresql://feynman_app:test_app@127.0.0.1:1/feynman_app',
      OBSERVABILITY_DATABASE_URL: databaseEnv.OBSERVABILITY_DATABASE_URL,
      BACKEND_BASE_URL: `http://127.0.0.1:${await freePort()}`,
      BACKEND_ORIGINS: 'http://127.0.0.1',
    }
    const failed = spawnBackend(failedEnv)
    const failedExit = await once(failed.child, 'exit', {
      signal: AbortSignal.timeout(15000),
    })
    assert.equal(failedExit[0], 1)

    assert.equal(overlap, true)
    assert.equal(crossOwnerSuccesses, 0)
    assert.equal(secretMarkerDetected, false)
    assert.deepEqual(signals.sort(), ['logs', 'metrics', 'traces'])

    // 空会话会在提取历史时失败，先完成一轮对话再模拟生成中断。
    const beforeCrash = await chat(clientA, firstUrl, a4.id, 'before-crash')
    await assertStatus(beforeCrash, 200)
    await beforeCrash.text()
    const crashGate = deferred()
    releaseGate = crashGate.resolve
    providers.setChatGate(crashGate.promise)
    const beforeCrashStart = providers.completionCalls
    const crashStart = await request(
      clientA,
      firstUrl,
      'POST',
      '/knowledge-docs/runs',
      { threadId: a4.id },
    )
    await assertStatus(crashStart, 201)
    const crashRunId = (await crashStart.json()).runId
    await waitFor(
      () => providers.completionCalls > beforeCrashStart,
      'workflow provider call before crash',
    )
    first.child.kill('SIGKILL')
    await once(first.child, 'exit')
    releaseGate()
    providers.setChatGate()
    first = spawnBackend({
      ...env,
      BACKEND_BASE_URL: firstUrl,
      BACKEND_ORIGINS: firstUrl,
    })
    await readyBackend(first, firstUrl)
    await pools.appPool.query(
      'UPDATE mastra.mastra_workflow_run_owners SET "leaseExpiresAt" = 0 WHERE "runId" = $1',
      [a4.id],
    )
    await waitFor(
      async () => (await getRun(crashRunId)).status === 'failed',
      'post-crash reconciliation retry',
    )
    await assertStatus(
      await request(clientA, firstUrl, 'DELETE', `/conversations/${a4.id}`),
      204,
    )

    const shutdownGate = deferred()
    releaseGate = shutdownGate.resolve
    providers.setChatGate(shutdownGate.promise)
    const activeChat = await chat(clientA, firstUrl, a2.id, 'shutdown-active')
    await waitFor(() => providers.active === 1, 'active chat before shutdown')
    await stopBackend(first, 3000)
    releaseGate()
    providers.setChatGate()
    assert.equal(first.child.signalCode, null)
    assert.equal(first.child.exitCode, 0)
    await activeChat.text().catch(() => {})

    await stopBackend(second)
    const owners = await pools.appPool.query(
      'SELECT count(*)::int AS count FROM mastra.mastra_workflow_run_owners WHERE "leaseExpiresAt" > floor(extract(epoch FROM now()) * 1000)::bigint AND "runId" = ANY($1::text[])',
      [[runId, emptyRunId]],
    )
    const fences = await pools.appPool.query(
      'SELECT count(*)::int AS count FROM mastra.mastra_memory_run_fences WHERE "retiredAt" IS NULL AND "runId" = ANY($1::text[])',
      [[a1.id, a2.id, a3.id, a4.id, b1.id]],
    )
    const advisory = await pools.appPool.query(
      "SELECT count(*)::int AS count FROM pg_locks WHERE locktype = 'advisory' AND database = (SELECT oid FROM pg_database WHERE datname = 'feynman_app')",
    )
    assert.deepEqual(
      [owners.rows[0].count, fences.rows[0].count, advisory.rows[0].count],
      [0, 0, 0],
    )
  } finally {
    releaseGate()
    providers.setChatGate()
    proxy.setEnabled(true)
    await Promise.all([stopBackend(first), stopBackend(second)])
    await proxy.close()
    await providers.close()
    if (clientA && clientB)
      await pools.db
        .delete(user)
        .where(inArray(user.email, [clientA.email, clientB.email]))
    await pools.close()
  }
})
