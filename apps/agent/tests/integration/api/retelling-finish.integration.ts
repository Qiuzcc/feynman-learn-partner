import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test, { after, before } from 'node:test'
import { eq, inArray } from 'drizzle-orm'
import type { Report } from '@feynman-learn-partner/contracts'
import type {
  FinishResult,
  Overview,
  SessionDetail,
  SessionSummary,
} from '../../../src/schemas/retellings'
import { prepareBackendDatabase, registerClient } from '../../helpers/backend'
import { startBackend } from '../../../src/api/server'
import { retellingSessions, user } from '../../../src/db/schema'
import { parseProfile } from '../../../src/mastra/memory/profile'
import { createOpenAICompatibleModel } from '../../../src/mastra/models/model'
import { sessionsFor } from '../../../src/services/retelling/sessions'
import { createSaveReport } from '../../../src/services/retelling/reports'
import { documentsFor } from '../../../src/services/document/documents'

const url = 'http://127.0.0.1:4293'
const other = 'http://127.0.0.1:4292'
const encryptionKey = randomBytes(32).toString('base64')
let pools: Awaited<ReturnType<typeof prepareBackendDatabase>>
type Server = Awaited<ReturnType<typeof startBackend>>
let first: Server
let second: Server
const users: string[] = []
function start(baseURL: string) {
  return startBackend({
    pools,
    baseURL,
    origins: [baseURL],
    registrationOpen: true,
    encryptionKey,
    secret: 'backend-test-secret-at-least-32-characters',
    observabilityEnabled: false,
  })
}
before(async () => {
  pools = await prepareBackendDatabase()
  first = await start(url)
  second = await start(other)
})
after(async () => {
  await first?.close()
  await second?.close()
  if (users.length) await pools.db.delete(user).where(inArray(user.id, users))
  await pools?.close()
})

async function read<T>(res: Response): Promise<T> {
  assert.equal(res.status, 200)
  return res.json()
}

async function fixture() {
  const { userId, cookie } = await registerClient(url)
  users.push(userId)
  const owner = { kind: 'member' as const, userId, resourceId: userId }
  const store = sessionsFor(owner, pools.db)
  const documents = documentsFor(owner, pools.db)
  const add = () =>
    documents.importMarkdown({ fileName: '测试.md', content: '# 示例' })
  const doc = await add()
  const memory = await first.store.getStore('memory')
  assert.ok(memory)
  const profile = async () =>
    parseProfile(
      (await memory.getResourceById({ resourceId: userId }))?.workingMemory,
    )
  const model = createOpenAICompatibleModel({
    baseURL: 'http://127.0.0.1:1',
    modelId: 'local',
    fetchImpl: async () =>
      Response.json({
        id: 'response',
        created: 1,
        model: 'local',
        choices: [
          {
            index: 0,
            finish_reason: 'stop',
            message: {
              role: 'assistant',
              content: JSON.stringify({
                summary: '简短反馈',
                changes: '',
                followUpQuestions: ['还可以补充什么？'],
                knowledgePoints: [
                  {
                    id: 'p',
                    name: '概念',
                    status: 'unverified',
                    reason: '尚无证据',
                  },
                ],
              }),
            },
          },
        ],
      }),
  })
  const save = createSaveReport(pools.db, async () => ({
    model,
    providerOptions: undefined,
    contextLimit: 200000,
  }))
  async function assess(documentId = doc.id) {
    const session = await store.create({ documentId, mode: 'closed' })
    const stream = await store.begin(session.id, session.revision, 'new')
    await store.append(session.id, stream.epoch, 1, '第一轮', 100)
    const row = await store.seal(session.id, stream.epoch, 'pause')
    return save(owner, row.id, row.transcriptVersion)
  }
  async function correct(report: Report, text: string) {
    const row = await store.get(report.sessionId)
    return store.patch(row.id, {
      revision: row.revision,
      edits: [{ segmentId: row.segments[0]!.id, text }],
    })
  }
  function request(path: string, body?: unknown, baseURL = url) {
    return fetch(baseURL + '/retellings/' + path, {
      headers: {
        origin: baseURL,
        cookie,
        'X-Expected-User-Id': userId,
        'content-type': 'application/json',
      },
      ...(body === undefined
        ? {}
        : { method: 'POST', body: JSON.stringify(body) }),
    })
  }
  const finish = (
    {
      sessionId,
      id,
      transcriptVersion,
    }: Pick<Report, 'sessionId' | 'id' | 'transcriptVersion'>,
    baseURL = url,
  ) =>
    request(sessionId + '/finish', { reportId: id, transcriptVersion }, baseURL)
  const history = async () =>
    read<SessionSummary[]>(await request('history?documentId=' + doc.id))
  const overview = async (
    date = new Date().toISOString().slice(0, 10),
    timeZone = 'UTC',
  ) =>
    read<Overview>(
      await request('overview?' + new URLSearchParams({ date, timeZone })),
    )
  return {
    userId,
    store,
    documents,
    add,
    doc,
    profile,
    memory,
    assess,
    correct,
    request,
    finish,
    history,
    overview,
    reassess: async (report: Report, text: string) => {
      const row = await correct(report, text)
      return save(owner, row.id, row.transcriptVersion)
    },
  }
}

async function countsByStep() {
  const { assess, reassess, finish, overview, history, profile, request } =
    await fixture()
  const count = async () => (await overview()).documents[0]!.completedCount
  const a = await assess()
  const counts = [await count()]
  const b = await reassess(a, '第二轮')
  counts.push(await count())
  const c = await reassess(b, '第三轮')
  counts.push(await count())
  assert.deepEqual(await profile(), {})
  assert.equal((await finish({ ...c, id: b.id })).status, 409)
  for (const response of await Promise.all([finish(c), finish(c, other)])) {
    assert.deepEqual(await read(response), {
      status: 'finished',
      memoryStatus: 'synced',
    })
    counts.push(await count())
  }
  assert.equal((await history()).length, 1)
  const detail = await read<SessionDetail>(await request(c.sessionId))
  assert.deepEqual(
    detail.reports.map(r => r.transcript),
    [['第一轮'], ['第二轮'], ['第三轮']],
  )
  assert.equal(detail.finalReportId, c.id)
  assert.equal((await finish(a)).status, 409)
  assert.equal((await finish(c)).status, 200)
  assert.equal((await history())[0]!.finishedAt, detail.finishedAt)
  return counts
}
test('先评估三轮再重复结束，只结算一次', async () =>
  assert.deepEqual(await countsByStep(), [0, 0, 0, 1, 1]))

async function retainedKeys() {
  const { assess, finish, profile, userId, doc, store } = await fixture()
  const report = await assess()
  const [result] = await Promise.all([
    finish(report),
    second.memory.mergeWorkingMemory({
      threadId: randomUUID(),
      resourceId: userId,
      workingMemory: { preferences: ['图解'] },
    }),
  ])
  assert.equal((await read<FinishResult>(result)).memoryStatus, 'synced')
  const merged = await profile()
  assert.deepEqual(merged.preferences, ['图解'])
  assert.deepEqual(merged.learningProgress?.[doc.id], {
    title: doc.title,
    summary: report.summary,
    reportId: report.id,
    completedAt: (await store.get(report.sessionId)).finishedAt,
  })
  assert.equal(
    (await second.memory.listThreads({ filter: { resourceId: userId } }))
      .threads.length,
    0,
  )
  return Object.keys(merged).sort()
}
test('无聊天线程时可与聊天并发写入', async () =>
  assert.deepEqual(await retainedKeys(), ['learningProgress', 'preferences']))

test('延迟重试不能覆盖新报告', async t => {
  const { assess, finish, profile, doc, history, memory, overview } =
    await fixture()
  const old = await assess()
  const failure = t.mock.method(
    memory,
    'mergeResourceWorkingMemory',
    async () => {
      throw new Error('synthetic failure')
    },
  )
  assert.deepEqual(await read(await finish(old)), {
    status: 'finished',
    memoryStatus: 'pending',
  })
  failure.mock.restore()
  const [pending] = await history()
  assert.equal(pending!.memoryStatus, 'pending')
  assert.equal(pending!.finalReportId, old.id)
  assert.equal(pending!.transcriptVersion, old.transcriptVersion)
  await first.close()
  first = await start(url)
  const newer = await assess()
  assert.equal(
    (await read<FinishResult>(await finish(newer))).memoryStatus,
    'synced',
  )
  assert.equal(
    (await read<FinishResult>(await finish(old, other))).memoryStatus,
    'synced',
  )
  const finalMemoryId = async () =>
    (await profile()).learningProgress?.[doc.id]?.reportId
  assert.equal(await finalMemoryId(), newer.id)
  assert.equal((await history())[1]!.finishedAt, pending!.finishedAt)
  assert.equal((await history())[1]!.memoryStatus, 'synced')
  const home = await overview()
  assert.equal(home.completedDocumentCount, 1)
  assert.equal(home.documents[0]!.latest!.finalReportId, newer.id)
  assert.equal(home.documents[0]!.completedCount, 2)
})

test('只保留最近五篇文档，跨实例同步不会丢失其他文档', async () => {
  const { assess, add, doc, finish, profile } = await fixture()
  const reports = [await assess()]
  for (let i = 0; i < 5; i++) reports.push(await assess((await add()).id))
  await read(await finish(reports[0]!))
  await Promise.all(
    reports
      .slice(1)
      .map(async (r, i) => read(await finish(r, i % 2 ? url : other))),
  )
  const entries = (await profile()).learningProgress!
  assert.equal(entries[doc.id], undefined)
  assert.deepEqual(
    Object.keys(entries).sort(),
    reports
      .slice(1)
      .map(r => r.documentId)
      .sort(),
  )
})

test('时区跨零点按自然日分组，历史和概览不带转写，同毫秒稳定排序', async () => {
  const { assess, finish, overview, history, request } = await fixture()
  for (const at of [
    '2026-12-13T15:59:59Z',
    '2026-12-13T16:00:00Z',
    '2026-12-19T15:59:59Z',
    '2026-12-19T16:00:00Z',
    '2026-12-19T16:00:00Z',
  ]) {
    const report = await assess()
    await read(await finish(report))
    await pools.db
      .update(retellingSessions)
      .set({ finishedAt: new Date(at) })
      .where(eq(retellingSessions.id, report.sessionId))
  }
  const home = await overview('2026-12-20', 'Asia/Shanghai')
  assert.deepEqual(
    home.days.map(d => d.count),
    [1, 0, 0, 0, 0, 1, 2],
  )
  assert.equal(home.days[0]!.date, '2026-12-14')
  const rows = await history()
  assert.deepEqual(rows[0]!.statusCounts, {
    mastered: 0,
    partial: 0,
    misunderstood: 0,
    unverified: 1,
  })
  assert.ok(!('knowledgePoints' in rows[0]!))
  assert.ok(rows[0]!.finalReportId > rows[1]!.finalReportId)
  assert.deepEqual(home.days[6]!.sessions, rows.slice(0, 2))
  assert.deepEqual(home.documents[0]!.latest, rows[0])
  assert.ok(!JSON.stringify([home, rows]).includes('第一轮'))
  for (const query of [
    'date=2026-02-30&timeZone=UTC',
    'date=2026-12-20&timeZone=bad',
  ])
    assert.equal((await request('overview?' + query)).status, 400)
})

test('原文删除仍可完成本人草稿，快照和历史不会跨用户访问', async () => {
  const a = await fixture()
  const b = await fixture()
  const report = await a.assess()
  await a.documents.delete(a.doc.id)
  const [draft] = (await a.overview()).documents
  assert.equal(draft!.draftId, report.sessionId)
  assert.equal(draft!.deleted, true)
  assert.deepEqual(await a.history(), [])
  assert.equal((await b.finish(report)).status, 404)
  assert.equal((await b.request('history?documentId=' + a.doc.id)).status, 404)
  assert.equal((await b.request(report.sessionId)).status, 404)
  assert.equal((await b.overview()).documents.length, 1)
  await read(await a.finish(report))
  const [row] = await a.history()
  assert.equal(row!.deleted, true)
  assert.equal((await a.overview()).documents[0]!.draftId, null)
  assert.equal(
    (await a.profile()).learningProgress?.[a.doc.id]!.title,
    a.doc.title,
  )
  assert.deepEqual(await b.profile(), {})
  await assert.rejects(a.store.begin(report.sessionId, 0, 'resume'), {
    status: 409,
  })
  await assert.rejects(
    a.store.create({ documentId: a.doc.id, mode: 'closed' }),
    { status: 404 },
  )
})

test('未评估、录音中、纠错后未重新评估均不能结束', async () => {
  const { assess, finish, store, doc, correct, history } = await fixture()
  const draft = await store.create({ documentId: doc.id, mode: 'closed' })
  assert.equal(
    (
      await finish({
        sessionId: draft.id,
        id: randomUUID(),
        transcriptVersion: 0,
      })
    ).status,
    409,
  )
  const report = await assess()
  const row = await store.get(report.sessionId)
  const stream = await store.begin(row.id, row.revision, 'new')
  assert.equal((await finish(report)).status, 409)
  await store.seal(row.id, stream.epoch, 'segment')
  const updated = await correct(report, '新转写')
  assert.equal((await finish(report)).status, 409)
  assert.equal(
    (await finish({ ...report, transcriptVersion: updated.transcriptVersion }))
      .status,
    409,
  )
  assert.deepEqual(await history(), [])
})

test('另一个实例已完成同步，迟到的失败也返回已同步', async t => {
  const { assess, finish, memory, history } = await fixture()
  const report = await assess()
  let concurrent: Response | undefined
  t.mock.method(memory, 'mergeResourceWorkingMemory', async () => {
    concurrent = await finish(report, other)
    throw new Error('synthetic failure')
  })
  const result = await read<FinishResult>(await finish(report))
  assert.ok(concurrent)
  assert.equal((await read<FinishResult>(concurrent)).memoryStatus, 'synced')
  assert.equal(result.memoryStatus, 'synced')
  assert.equal((await history())[0]!.memoryStatus, 'synced')
})
