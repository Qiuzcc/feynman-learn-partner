import { createTelemetry } from '../../../src/observability/telemetry'
import type { Signal } from '../../../src/observability/operation'
import {
  DocumentStore,
  documentsFor,
} from '../../../src/services/document/documents'
import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID, randomBytes } from 'node:crypto'
import { guestSession } from '../../helpers/guest'
import { prepareIdentityDatabase } from '../../helpers/postgres'
import { startProviders } from '../../helpers/providers'
import { startBackend } from '../../../src/api/server'
import { readPublicServices } from '../../../src/config/public-services'
import { setTimeout as delay } from 'node:timers/promises'
async function setup(t: test.TestContext, limit = '1') {
  let denied = false
  const pools = await prepareIdentityDatabase(),
    provider = await startProviders()
  const baseURL = 'http://127.0.0.1:4297'
  let calls = 0
  const publicServices = readPublicServices({
    BACKEND_PUBLIC_MODEL_PROVIDER: 'deepseek',
    BACKEND_PUBLIC_MODEL_ID: 'deepseek-flash',
    BACKEND_PUBLIC_MODEL_API_KEY: 'test',
    BACKEND_PUBLIC_MODEL_USER_DAILY_CALLS: limit,
  })
  const signals: Signal[] = []
  const options = {
    telemetry: createTelemetry(s => signals.push(s)),
    pools,
    baseURL,
    origins: [baseURL],
    secret: randomBytes(32).toString('hex'),
    encryptionKey: randomBytes(32).toString('base64'),
    observabilityEnabled: false,
    publicServices,
    publicFetchImpl: async (_: unknown, init?: RequestInit) => {
      calls++
      if (denied) return new Response(null, { status: 401 })
      return fetch(provider.url + '/chat/completions', init)
    },
  }
  const server = await startBackend(options)
  const g = await guestSession(options)
  t.after(async () => {
    await server.close()
    await provider.close()
    await pools.appPool.query('delete from auth."user" where id=$1', [g.id])
    await pools.close()
  })
  const post = (path: string, data?: object, method = 'POST') =>
    fetch(baseURL + path, {
      method,
      headers: {
        origin: baseURL,
        cookie: g.cookie,
        'X-Expected-User-Id': g.id,
        'content-type': 'application/json',
      },
      body: JSON.stringify(data),
    })
  const res = await post('/conversations', {})
  assert.equal(res.status, 201)
  const thread = (await res.json()).conversation.id
  const id = randomUUID(),
    msg = { id, role: 'user', parts: [{ type: 'text', text: 'hello' }] }
  const chat = (extra = {}) =>
    post('/chat/personalAssistant', {
      messages: [msg],
      memory: { thread },
      ...extra,
    })
  return {
    server,
    signals,
    store: documentsFor({ kind: 'anonymous', userId: g.id }, pools.db),
    post,
    thread,
    chat,
    msg,
    id,
    calls: () => calls,
    deny: (v: boolean) => {
      denied = v
    },
  }
}

async function replyText(response: Response) {
  return (await response.text())
    .split('\n')
    .filter(s => s.startsWith('data: {'))
    .map(s => JSON.parse(s.slice(6)).delta ?? '')
    .join('')
}

test('游客同步阈值失败会释放额度和并发槽位，同一消息可重试', async t => {
  const { server, chat, calls, post, thread } = await setup(t)
  const update = t.mock.method(
    server.memory,
    'updateObservationalMemoryConfig',
    async () => {
      throw new Error('synthetic threshold update failure')
    },
  )
  // 游客只有一次模型额度和两个并发槽位。
  for (let i = 0; i < 2; i++) {
    const failed = await chat()
    assert.equal(failed.status, 500)
    assert.equal(calls(), 0)
    for (
      let j = 0;
      j < 100 &&
      (await server.workflows.getRunOwnership({ runId: thread }))?.live;
      j++
    )
      await delay(10)
  }
  assert.equal(update.mock.callCount(), 2)
  update.mock.restore()
  const reply = await chat()
  assert.equal(reply.status, 200)
  assert.equal(await replyText(reply), 'reply:deepseek-flash')
  assert.equal(calls(), 1)
  const usage = await post(
    '/context/usage?threadId=' + thread,
    undefined,
    'GET',
  )
  assert.equal(usage.status, 200)
  assert.equal((await usage.json()).messageThreshold, 160_000)
})

test('游客首问、重复提交、限额与历史', async t => {
  const { chat, thread, id, msg, calls, signals } = await setup(t)
  assert.equal((await chat({ memory: { thread, options: {} } })).status, 400)
  const first = await chat()
  assert.equal(first.status, 200)
  assert.equal(await replyText(first), 'reply:deepseek-flash')
  assert.equal(calls(), 1)
  const duplicate = await chat()
  assert.equal(duplicate.status, 409)
  assert.equal((await duplicate.json()).code, 'message_already_accepted')
  const edit = await chat({
    replaceFromMessageId: id,
    messages: [{ ...msg, id: randomUUID() }],
  })
  assert.equal(edit.status, 429)
  assert.equal((await edit.json()).code, 'public_quota_exhausted')
  assert.deepEqual(
    signals.filter(s => s.operation === 'chat.stream').map(s => s.outcome),
    ['rejected', 'succeeded', 'rejected', 'rejected'],
  )
  assert.equal(calls(), 1)
})

test('仅明确要求搜索时才预检搜索服务', async t => {
  const { chat, msg } = await setup(t, '30')
  for (const [text, expected] of [
    ['联网查询散射', 403],
    ['物联网是什么', 200],
    ['不要联网，解释递归', 200],
  ] as const) {
    const res = await chat({
      messages: [{ ...msg, id: randomUUID(), parts: [{ type: 'text', text }] }],
    })
    assert.equal(res.status, expected, text)
    if (expected === 403) assert.equal((await res.json()).service, 'search')
    else assert.match(await res.text(), /deepseek-flash/)
  }
})

test('正文生成时鉴权失败后保留审定大纲，允许重读并继续同一任务', async t => {
  const { chat, post, thread, deny, store, calls } = await setup(t, '30')
  const reply = await chat()
  assert.equal(reply.status, 200)
  await reply.text()
  const create = await post('/knowledge-docs/runs', { threadId: thread })
  assert.equal(create.status, 201)
  const path = '/knowledge-docs/runs/' + (await create.json()).runId
  const read = async () =>
    (await (await post(path, undefined, 'GET')).json()).run
  async function waitForReview() {
    for (let i = 0; i < 100; i++) {
      await delay(80)
      const run = await read()
      if (run.status !== 'running') {
        assert.equal(run.status, 'suspended')
        return run
      }
    }
    throw Error('工作流未暂停')
  }
  const outline = await waitForReview()
  assert.equal(outline.stage, 'outline')
  const draft = '审定后的大纲'
  assert.equal(
    (await post(path + '/draft', { content: draft }, 'PATCH')).status,
    204,
  )
  deny(true)
  assert.equal((await post(path + '/resume', { outline: draft })).status, 202)
  const failed = await waitForReview()
  assert.equal(failed.blocked?.issue.code, 'public_service_unavailable')
  assert.equal(failed.stage, 'outline')
  assert.equal(failed.outline, outline.outline)
  assert.equal((await read()).draft, draft)
  deny(false)
  assert.equal((await post(path + '/resume', { outline: draft })).status, 202)
  const document = await waitForReview()
  assert.equal(document.stage, 'document')
  assert.ok(document.document)
  assert.equal(document.blocked, undefined)
  assert.equal(document.draft, null)

  // 预检通过后，另一个导入先占了最后一个名额。
  const add = () =>
    store.importMarkdown({ fileName: 'test.md', content: '# 测试' })
  const first = await add()
  for (let i = 0; i < 3; i++) await add()
  const save = DocumentStore.prototype.save
  t.mock.method(
    DocumentStore.prototype,
    'save',
    async function (this: DocumentStore, ...args: Parameters<typeof save>) {
      await add()
      return save.apply(this, args)
    },
    { times: 1 },
  )
  const reviewed = '# 审定正文'
  const before = calls()
  assert.equal(
    (await post(path + '/resume', { document: reviewed })).status,
    202,
  )
  const blocked = await waitForReview()
  assert.equal(blocked.stage, 'document')
  assert.equal(blocked.draft, reviewed)
  assert.ok(blocked.error)
  await store.delete(first.id)
  assert.equal(
    (await post(path + '/resume', { document: reviewed })).status,
    202,
  )
  for (let i = 0; i < 100; i++) {
    await delay(80)
    if ((await read()).status === 'success') break
  }
  assert.equal((await read()).status, 'success')
  assert.equal(calls(), before)
})
