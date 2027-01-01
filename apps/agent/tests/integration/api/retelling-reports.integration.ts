import { createTelemetry } from '../../../src/observability/telemetry'
import type { Signal } from '../../../src/observability/operation'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import test, { before, after, beforeEach } from 'node:test'
import { inArray } from 'drizzle-orm'
import type { Report, SessionView } from '@feynman-learn-partner/contracts'
import { prepareBackendDatabase, registerClient } from '../../helpers/backend'
import { startBackend } from '../../../src/api/server'
import {
  modelConnections,
  modelEntries,
  user,
  userSettings,
} from '../../../src/db/schema'
import { sessionsFor } from '../../../src/services/retelling/sessions'
import { documentsFor } from '../../../src/services/document/documents'
import { createCredentials } from '../../../src/services/settings/credentials'

const firstIds = Array.from({ length: 8 }, (_, i) => 'p' + i)
const url = 'http://127.0.0.1:4295'
const otherUrl = 'http://127.0.0.1:4294'
const encryptionKey = randomBytes(32).toString('base64')
let pools: Awaited<ReturnType<typeof prepareBackendDatabase>>
const servers: Awaited<ReturnType<typeof startBackend>>[] = []
const users: string[] = []
let tooLong = false
let highUsage = false
let ids = firstIds
let during: (() => Promise<void>) | undefined
let hookResult: Promise<void> | undefined
const inputs: {
  previous: unknown
  checklist: unknown
  transcript: string[]
  markdown: string
}[] = []
const provider = createServer(async (req, res) => {
  let raw = ''
  for await (const chunk of req) raw += chunk
  const body = JSON.parse(raw)
  const input = JSON.parse(body.messages.at(-1).content)
  inputs.push(input)
  if (tooLong) {
    res.writeHead(413, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: { message: 'request refused' } }))
    return
  }
  const knowledgePoints = ids.map((id, i) => ({
    id,
    name: '要点' + id,
    status: i < 5 ? 'mastered' : 'unverified',
    reason: '本次依据' + i,
  }))
  const hook = during
  during = undefined
  if (hook) {
    hookResult = hook()
    await hookResult.catch(() => {})
  }
  res.setHeader('content-type', 'application/json')
  res.end(
    JSON.stringify({
      id: 'reply',
      ...(highUsage && {
        usage: {
          prompt_tokens: 209000,
          completion_tokens: 1000,
          total_tokens: 210000,
        },
      }),
      created: 1,
      model: 'local',
      choices: [
        {
          index: 0,
          finish_reason: 'stop',
          message: {
            role: 'assistant',
            content: JSON.stringify({
              summary: '本轮总结',
              changes: '',
              followUpQuestions: [],
              knowledgePoints,
            }),
          },
        },
      ],
    }),
  )
})

const signals: Signal[] = []
before(async () => {
  pools = await prepareBackendDatabase()
  provider.listen(0, '127.0.0.1')
  await once(provider, 'listening')
  for (const baseURL of [url, otherUrl])
    servers.push(
      await startBackend({
        telemetry: createTelemetry(s => signals.push(s)),
        pools,
        baseURL,
        origins: [baseURL],
        registrationOpen: true,
        encryptionKey,
        secret: 'backend-test-secret-at-least-32-characters',
      }),
    )
})
beforeEach(() => {
  tooLong = false
  highUsage = false
  ids = firstIds
  signals.length = 0
  inputs.length = 0
  during = undefined
  hookResult = undefined
})
after(async () => {
  provider.close()
  for (const server of servers) await server.close()
  if (users.length) await pools.db.delete(user).where(inArray(user.id, users))
  await pools?.close()
})
async function fixture(
  configure = true,
  contextWindow = 200000,
  contextUsageLimit = 200000,
) {
  const { userId, cookie } = await registerClient(url)
  users.push(userId)
  if (configure) {
    const address = provider.address()
    assert.ok(address && typeof address !== 'string')
    const model = {
      userId,
      providerId: 'local',
      providerName: 'local',
      baseUrl: 'http://127.0.0.1:' + address.port + '/v1',
    }
    const connectionId = randomUUID()
    const defaultModelEntryId = randomUUID()
    await pools.db.insert(modelConnections).values({
      ...model,
      id: connectionId,
      nonce: 'local',
      encryptedApiKey: createCredentials(encryptionKey).seal(
        { userId, purpose: 'model', id: connectionId },
        'test',
      ),
    })
    await pools.db.insert(modelEntries).values({
      ...model,
      id: defaultModelEntryId,
      connectionId,
      modelId: 'local',
      contextWindow,
      reasoningLevels: '["high"]',
    })
    await pools.db
      .insert(userSettings)
      .values({ userId, defaultModelEntryId, contextUsageLimit })
  }
  const store = sessionsFor({ userId }, pools.db)
  const documents = documentsFor({ userId }, pools.db)
  const duplicate = () =>
    documents.importMarkdown({ fileName: '测试.md', content: '# 测试' })
  const doc = await duplicate()
  async function record(documentId = doc.id) {
    const session = await store.create({ documentId, mode: 'reference' })
    const stream = await store.begin(session.id, session.revision, 'new')
    await store.append(session.id, stream.epoch, 1, '初讲', 50)
    return store.seal(session.id, stream.epoch, 'pause')
  }
  function submit(session: SessionView, baseURL = url) {
    return fetch(baseURL + '/retellings/' + session.id + '/reports', {
      method: 'POST',
      headers: {
        origin: baseURL,
        cookie,
        'X-Expected-User-Id': userId,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ transcriptVersion: session.transcriptVersion }),
    })
  }
  return { store, documents, duplicate, record, submit, doc, userId }
}
async function read(response: Response): Promise<Report> {
  assert.equal(response.status, 200)
  return response.json()
}
function edit(
  store: ReturnType<typeof sessionsFor>,
  session: SessionView,
  text: string,
) {
  return store.patch(session.id, {
    revision: session.revision,
    edits: [{ segmentId: session.segments[0]!.id, text }],
  })
}

test('超过聊天预算的有效报告仍保存，供应商拒绝后可重试', async () => {
  const { store, record, submit } = await fixture(true, 1000000)
  highUsage = true
  const session = await record()
  const first = await read(await submit(session))
  assert.deepEqual((await store.get(session.id)).reports, [first])
  const next = await edit(store, session, '第二轮')
  tooLong = true
  assert.equal((await submit(next)).status, 413)
  const saved = await store.get(session.id)
  assert.deepEqual(saved.reports, [first])
  assert.deepEqual(saved.segments, next.segments)
  tooLong = false
  assert.equal((await read(await submit(next))).round, 2)
  assert.equal(inputs.length, 3)
})

test('历史聊天偏好超过当前模型窗口仍能发起评估', async () => {
  const { record, submit } = await fixture(true, 128000, 1000000)
  await read(await submit(await record()))
  assert.equal(inputs.length, 1)
})

async function nextSessionIds() {
  const { record, submit } = await fixture()
  const first = await read(await submit(await record()))
  assert.equal(first.mastered, 5)
  assert.equal(first.total, 8)
  ids = firstIds.toReversed()
  const next = await read(await submit(await record()))
  assert.equal(inputs[1]?.previous, null)
  assert.deepEqual(
    inputs[1]?.checklist,
    firstIds.map(id => ({ id, name: '要点' + id })),
  )
  return next.knowledgePoints.map(point => point.id)
}
test('同版本另开复述仍用原八项', async () =>
  assert.deepEqual(await nextSessionIds(), firstIds))

async function editDuringAssessment() {
  const { record, submit, store } = await fixture()
  const session = await record()
  during = async () => {
    const newer = await edit(store, session, '纠错')
    await read(await submit(newer, otherUrl))
  }
  const result = await submit(session)
  await hookResult
  const restored = await store.get(session.id)
  assert.deepEqual(
    restored.reports.map(r => r.transcriptVersion),
    [2],
  )
  return result.status
}
test('旧评估迟到不覆盖纠错', async () =>
  assert.equal(await editDuringAssessment(), 409))

test('切模式复用结果，二次纠错按最新转写评估，保留原报告和逐轮快照', async () => {
  const { store, submit, record } = await fixture()
  const session = await record()
  const first = await read(await submit(session))
  const changed = await store.patch(session.id, {
    revision: session.revision,
    mode: 'outline',
  })
  assert.deepEqual(await read(await submit(changed)), first)
  assert.equal(inputs.length, 1)
  assert.deepEqual(
    signals.filter(s => s.operation === 'retelling.assess').map(s => s.outcome),
    ['succeeded'],
  )
  const fixed = await edit(
    store,
    await edit(store, changed, '纠错一'),
    '纠错二',
  )
  const stream = await store.begin(session.id, fixed.revision, 'new')
  await store.append(session.id, stream.epoch, 1, '补讲', 10)
  const next = await store.seal(session.id, stream.epoch, 'segment')
  const second = await read(await submit(next))
  assert.equal(second.round, 2)
  assert.deepEqual(inputs[1]?.transcript, ['纠错二', '补讲'])
  assert.ok(inputs[1]?.previous)
  assert.ok(!JSON.stringify(inputs[1]?.previous).includes(session.id))
  assert.equal(inputs[1]?.markdown, '# 测试')
  assert.ok(!JSON.stringify(inputs).includes('reference'))
  const restored = await store.get(session.id)
  assert.deepEqual(restored.reports, [first, second])
  assert.equal(restored.memoryStatus, null)
  assert.equal(restored.finalReportId, null)
  assert.equal(restored.status, 'draft')
  const { rows } = await pools.appPool.query(
    'select transcript from app.retelling_reports where session_id=$1 order by round',
    [session.id],
  )
  assert.deepEqual(
    rows.map(row => row.transcript),
    [['初讲'], ['纠错二', '补讲']],
  )
})

test('同名同内容的其他文档和改稿独立生成清单', async () => {
  const { record, submit, duplicate, documents, doc } = await fixture()
  const session = await record()
  const original = await read(await submit(session))
  ids = ['q']
  assert.equal(
    (await read(await submit(await record((await duplicate()).id)))).total,
    1,
  )
  await documents.update(doc.id, '# 改稿')
  assert.equal((await read(await submit(await record()))).total, 1)
  assert.deepEqual(
    inputs.map(input => input.checklist),
    [null, null, null],
  )
  assert.deepEqual(await read(await submit(session)), original)
})

test('漏项和伪造 ID 不入库，允许同一版本重试', async () => {
  const { record, submit, store } = await fixture()
  const session = await record()
  const first = await read(await submit(session))
  const next = await edit(store, session, '重试')
  ids = firstIds.slice(1)
  assert.equal((await submit(next)).status, 502)
  ids = ['fake', ...ids]
  assert.equal((await submit(next)).status, 502)
  assert.deepEqual((await store.get(session.id)).reports, [first])
  ids = firstIds
  assert.equal((await read(await submit(next))).round, 2)
})

test('跨实例重复提交只调用一次，其他会话并发首评不能覆盖清单', async () => {
  const { record, submit, store } = await fixture()
  const a = await record()
  const b = await record()
  during = async () => {
    const busy = await submit(a, otherUrl)
    assert.equal(busy.status, 409)
    assert.equal((await busy.json()).code, 'assessment_busy')
    ids = ['winner']
    assert.equal((await read(await submit(b, otherUrl))).total, 1)
  }
  const stale = await submit(a)
  await hookResult
  assert.equal(stale.status, 409)
  assert.equal(inputs.length, 2)
  assert.deepEqual((await store.get(a.id)).reports, [])
  assert.equal((await read(await submit(a))).total, 1)
  assert.deepEqual(inputs[2]?.checklist, [{ id: 'winner', name: '要点winner' }])
})

test('禁止越权、未配置、活动录音和空白转写', async () => {
  const alice = await fixture(false)
  const bob = await fixture()
  const session = await alice.record()
  assert.equal((await bob.submit(session)).status, 404)
  const unconfigured = await alice.submit(session)
  assert.equal(unconfigured.status, 409)
  assert.equal((await unconfigured.json()).code, 'model_not_configured')
  const recording = await alice.store.begin(
    session.id,
    session.revision,
    'resume',
  )
  assert.equal((await alice.submit(recording)).status, 409)
  const empty = await edit(bob.store, await bob.record(), '  ')
  const blank = await bob.submit(empty)
  assert.equal(blank.status, 409)
  assert.equal((await blank.json()).code, 'empty_transcript')
  assert.equal(inputs.length, 0)
})

test('旧评估失败也不能干扰新转写，过期的认领可自动恢复', async () => {
  const { record, submit, store } = await fixture()
  const session = await record()
  ids = []
  during = async () => {
    await edit(store, session, '已纠错')
  }
  const stale = await submit(session)
  await hookResult
  assert.equal(stale.status, 409)
  await pools.appPool.query(
    "update app.retelling_sessions set assessment_token='lost',assessment_expires_at=clock_timestamp() - interval '1 second' where id=$1",
    [session.id],
  )
  ids = firstIds
  const current = await store.get(session.id)
  const report = await read(await submit(current, otherUrl))
  assert.equal(report.transcriptVersion, current.transcriptVersion)
  assert.equal(report.round, 1)
})
