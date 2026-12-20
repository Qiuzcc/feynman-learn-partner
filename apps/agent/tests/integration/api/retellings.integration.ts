import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test, { after, before } from 'node:test'
import { inArray } from 'drizzle-orm'
import type { SessionView } from '@feynman-learn-partner/contracts'
import { prepareBackendDatabase, registerClient } from '../../helpers/backend'
import { startBackend } from '../../../src/api/server'
import { user } from '../../../src/db/schema'
import { sessionsFor } from '../../../src/services/retelling/sessions'
import { documentsFor } from '../../../src/services/document/documents'

const url = 'http://127.0.0.1:4296'
const userIds: string[] = []
let pools: Awaited<ReturnType<typeof prepareBackendDatabase>>
let server: Awaited<ReturnType<typeof startBackend>>

before(async () => {
  pools = await prepareBackendDatabase()
  server = await startBackend({
    pools,
    baseURL: url,
    origins: [url],
    secret: 'backend-test-secret-at-least-32-characters',
    encryptionKey: randomBytes(32).toString('base64'),
    registrationOpen: true,
  })
})

after(async () => {
  await server?.close()
  if (userIds.length)
    await pools.db.delete(user).where(inArray(user.id, userIds))
  await pools?.close()
})

async function client() {
  const { userId, cookie } = await registerClient(url)
  userIds.push(userId)
  const request = (
    method: string,
    path: string,
    body?: unknown,
    expected = userId,
  ) =>
    fetch(url + '/retellings' + path, {
      method,
      headers: {
        cookie,
        origin: url,
        'X-Expected-User-Id': expected,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    })
  return {
    userId,
    request,
    create: (documentId: string) =>
      request('POST', '', { documentId, mode: 'closed' }),
    get: (id: string) => request('GET', '/' + id),
    patch: (id: string, body: unknown) => request('PATCH', '/' + id, body),
    documents: documentsFor({ userId }, pools.db),
  }
}

async function view(response: Response): Promise<SessionView> {
  assert.equal(response.status, 200)
  return response.json()
}

async function draft() {
  const alice = await client()
  const doc = await alice.documents.importMarkdown({
    fileName: '笔记.md',
    content: '# 初稿',
  })
  const session = await view(await alice.create(doc.id))
  return {
    alice,
    doc,
    session,
    store: sessionsFor(alice, pools.db),
  }
}

test('两段确认文本可恢复且跨用户不可见', async () => {
  const { alice, doc, session, store } = await draft()
  const { id } = session
  assert.equal((await alice.patch(id, { revision: 1 })).status, 400)
  assert.equal(session.status, 'draft')
  assert.equal(session.memoryStatus, null)
  assert.equal(session.finishedAt, null)
  assert.equal(session.finalReportId, null)
  assert.deepEqual(session.reports, [])
  const first = await store.begin(id, session.revision, 'new')
  await store.append(id, first.epoch, 1, '甲', 100)
  const sealed = await store.seal(id, first.epoch, 'segment')
  const second = await store.begin(id, sealed.revision, 'new')
  await store.append(id, second.epoch, 1, '乙', 200)
  await store.seal(id, second.epoch, 'interrupted')
  const restored = await view(await alice.get(id))
  assert.deepEqual(
    restored.segments.map(s => s.text),
    ['甲', '乙'],
  )
  assert.equal(restored.streamState, 'interrupted')
  assert.equal(restored.transcriptVersion, 2)
  const bob = await client()
  assert.equal((await bob.get(id)).status, 404)
  assert.equal((await bob.create(doc.id)).status, 404)
  assert.equal(
    (await bob.patch(id, { revision: restored.revision, mode: 'reference' }))
      .status,
    404,
  )
  await assert.rejects(
    sessionsFor(bob, pools.db).begin(id, restored.revision, 'resume'),
    { status: 404 },
  )
  assert.equal(await sessionsFor(bob, pools.db).latestDraft(), null)
  await assert.rejects(
    pools.appPool.query(
      'insert into app.retelling_segments (id,user_id,session_id,number,text,duration_ms,epoch,epoch_duration_ms,last_key) values ($1,$2,$3,3,$4,100,3,100,1)',
      [randomUUID(), bob.userId, id, '丙'],
    ),
    { code: '23503' },
  )
})

test('改查阅方式不改转写版本，旧流不可回写', async () => {
  const { alice, session, store } = await draft()
  const { id } = session
  const first = await store.begin(id, session.revision, 'new')
  const [mode] = await Promise.all([
    alice.patch(id, { revision: first.revision, mode: 'reference' }),
    store.append(id, first.epoch, 1, '甲', 100),
  ])
  assert.equal(mode.status, 200)
  const recovered = sessionsFor(alice, pools.db)
  const saved = await recovered.get(id)
  assert.equal(saved.transcriptVersion, 1)
  assert.equal(saved.mode, 'reference')
  await assert.rejects(recovered.begin(id, session.revision, 'resume'), {
    status: 409,
  })
  const next = await recovered.begin(id, saved.revision, 'resume')
  await assert.rejects(store.append(id, first.epoch, 2, '旧', 200), {
    status: 409,
  })
  await assert.rejects(store.seal(id, first.epoch, 'interrupted'), {
    status: 409,
  })
  await recovered.append(id, next.epoch, 1, '乙', 50)
  const paused = await recovered.seal(id, next.epoch, 'pause')
  assert.deepEqual(
    paused.segments.map(s => [s.text, s.durationMs]),
    [['甲乙', 150]],
  )
  await assert.rejects(store.append(id, next.epoch, 2, '旧', 200), {
    status: 409,
  })
})

test('暂停后续原段，每代确认序号去重并按累计音频时长计时', async () => {
  const { session, store } = await draft()
  const { id } = session
  const first = await store.begin(id, session.revision, 'new')
  await store.append(id, first.epoch, 1, '甲', 100)
  await assert.rejects(store.append(id, first.epoch, 3, '丙', 200), {
    status: 409,
  })
  await assert.rejects(store.append(id, first.epoch, 2, '乙', 90), {
    status: 409,
  })
  await store.append(id, first.epoch, 2, '乙', 150)
  await store.append(id, first.epoch, 1, '甲', 200)
  const paused = await store.seal(id, first.epoch, 'pause')
  const next = await store.begin(id, paused.revision, 'resume')
  await Promise.all([1, 2].map(() => store.append(id, next.epoch, 1, '丙', 70)))
  const done = await store.seal(id, next.epoch, 'segment')
  assert.deepEqual(
    done.segments.map(s => [s.text, s.durationMs]),
    [['甲乙丙', 220]],
  )
  assert.equal(done.transcriptVersion, 3)
  const empty = await store.begin(id, done.revision, 'new')
  const lost = await store.seal(id, empty.epoch, 'interrupted')
  assert.equal(lost.emptyCurrentSegment, true)
  assert.equal(lost.streamState, 'interrupted')
  assert.deepEqual(lost.segments, done.segments)
  assert.equal(lost.transcriptVersion, done.transcriptVersion)
  const resume = await store.begin(id, lost.revision, 'resume')
  const appended = await store.append(id, resume.epoch, 1, '丁', 50)
  assert.ok(!(await store.get(id)).emptyCurrentSegment)
  assert.deepEqual(
    appended.segments.map(s => s.text),
    ['甲乙丙', '丁'],
  )
})

test('纠错必须先停流，错误片段和过期窗口不能覆盖新文本', async () => {
  const { alice, session, store } = await draft()
  const { id } = session
  const start = await store.begin(id, session.revision, 'new')
  const active = await store.append(id, start.epoch, 1, '甲', 100)
  const edit = { segmentId: active.segments[0]!.id, text: '乙' }
  assert.equal(
    (await alice.patch(id, { revision: active.revision, edits: [edit] }))
      .status,
    409,
  )
  const { revision } = await store.seal(id, start.epoch, 'pause')
  assert.equal(
    (
      await alice.patch(id, {
        revision,
        edits: [edit, { ...edit, segmentId: randomUUID() }],
      })
    ).status,
    404,
  )
  assert.equal((await store.get(id)).segments[0]!.text, '甲')
  const corrected = await view(
    await alice.patch(id, { revision, edits: [edit] }),
  )
  assert.equal(corrected.transcriptVersion, 2)
  assert.equal(corrected.segments[0]!.text, '乙')
  assert.equal(
    (await alice.patch(id, { revision, edits: [{ ...edit, text: '旧' }] }))
      .status,
    409,
  )
  const same = await view(
    await alice.patch(id, { revision: corrected.revision, edits: [edit] }),
  )
  assert.equal(same.transcriptVersion, 2)
})

test('访问和收藏保留指纹，正文变化产生新快照，删除原文后只保留既有会话', async () => {
  const { alice, doc, session, store } = await draft()
  await alice.documents.visit(doc.id)
  await alice.documents.setFavorite(doc.id, true)
  const copy = await view(await alice.create(doc.id))
  assert.equal(copy.contentVersion, session.contentVersion)
  await alice.documents.update(doc.id, '# 改稿')
  const fresh = await view(await alice.create(doc.id))
  assert.notEqual(fresh.contentVersion, session.contentVersion)
  assert.equal(fresh.markdown, '# 改稿')
  await alice.documents.delete(doc.id)
  assert.equal((await alice.create(doc.id)).status, 404)
  assert.deepEqual(await view(await alice.get(session.id)), session)
  assert.equal((await store.latestDraft())?.id, fresh.id)
})

test('限制身份、路径及可写字段', async () => {
  const { alice, session, doc } = await draft()
  const { id, revision } = session
  assert.equal(
    (await alice.request('GET', '/' + id, undefined, randomUUID())).status,
    409,
  )
  assert.equal((await fetch(url + '/retellings/' + id)).status, 401)
  assert.equal(
    (await fetch(url + '/retellings/' + id + '/unknown')).status,
    404,
  )
  assert.equal(
    (await fetch(url + '/retellings/' + id, { method: 'DELETE' })).status,
    404,
  )
  assert.equal(
    (
      await alice.request('POST', '', {
        documentId: doc.id,
        mode: 'closed',
        userId: randomUUID(),
      })
    ).status,
    400,
  )
  for (const input of [
    { mode: 'invalid' },
    { markdown: '改' },
    { status: 'finished' },
    { reports: [] },
    { userId: randomUUID() },
  ]) {
    assert.equal(
      (await alice.patch(id, { revision, mode: 'outline', ...input })).status,
      400,
    )
  }
  assert.deepEqual(await view(await alice.get(id)), session)
})
