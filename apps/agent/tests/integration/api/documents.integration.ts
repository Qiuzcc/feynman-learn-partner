import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'
import { eq, inArray } from 'drizzle-orm'
import { knowledgeDocuments, user } from '../../../src/db/schema'
import { prepareBackendDatabase, registerClient } from '../../helpers/backend'
import { startBackend } from '../../../src/api/server'
import { documentsFor } from '../../../src/services/document/documents'
import { modelConnections, modelEntries } from '../../../src/db/schema'

test('无聊天也能导入并编辑', async () => {
  const pools = await prepareBackendDatabase()
  const url = 'http://127.0.0.1:4298'
  const server = await startBackend({
    pools,
    baseURL: url,
    origins: [url],
    secret: 'backend-test-secret-at-least-32-characters',
    encryptionKey: randomBytes(32).toString('base64'),
    registrationOpen: true,
  })
  const alice = await registerClient(url)
  const bob = await registerClient(url)
  const postBody = (body: BodyInit) =>
    fetch(url + '/knowledge-docs/import', {
      method: 'POST',
      headers: {
        cookie: alice.cookie,
        origin: url,
        'X-Expected-User-Id': alice.userId,
        'Content-Type': 'application/json',
      },
      body,
    })
  const post = (fileName: string, content: string) =>
    postBody(JSON.stringify({ fileName, content }))
  async function importAsAlice(fileName: string, content: string) {
    const response = await post(fileName, content)
    assert.equal(response.status, 200)
    return (await response.json()).document
  }
  try {
    assert.equal((await importAsAlice('笔记.md', '# 网络')).title, '笔记')
    const duplicate = await importAsAlice('笔记.md', '正文')
    assert.equal(duplicate.title, '笔记')
    const store = documentsFor(alice, pools.db)
    const docs = await store.list({ tab: 'recent', sort: 'recent', query: '' })
    assert.equal(new Set(docs.map(doc => doc.id)).size, 2)
    const [row] = await pools.db
      .select()
      .from(knowledgeDocuments)
      .where(eq(knowledgeDocuments.id, duplicate.id))
    assert.equal(row?.sourceType, 'imported')
    assert.equal(row?.threadId, null)
    assert.equal(row?.runId, null)
    for (const change of [
      { sourceType: 'generated' },
      { threadId: randomUUID() },
      { runId: randomUUID() },
    ] as const) {
      await assert.rejects(
        pools.db
          .update(knowledgeDocuments)
          .set(change)
          .where(eq(knowledgeDocuments.id, duplicate.id))
          .execute(),
        (error: Error) =>
          error.cause instanceof Error &&
          'constraint' in error.cause &&
          error.cause.constraint === 'knowledge_documents_source_check',
      )
    }
    await assert.rejects(documentsFor(bob, pools.db).visit(duplicate.id), {
      status: 404,
    })
    const patch = (body: unknown, client = alice) =>
      fetch(url + '/knowledge-docs/' + duplicate.id, {
        method: 'PATCH',
        headers: {
          cookie: client.cookie,
          origin: url,
          'X-Expected-User-Id': client.userId,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      })
    const before = await store.update(duplicate.id, '# 新标题')
    assert.equal(before.title, '笔记')
    for (const body of [
      { title: '  ' },
      { title: '无\n效' },
      { title: '无\u0000效' },
      { title: '冲突', content: '不应写入' },
    ])
      assert.equal((await patch(body)).status, 400)
    assert.equal((await patch({ title: '越权' }, bob)).status, 404)
    const renamed = await patch({ title: '  我的文档  ' })
    assert.equal(renamed.status, 200)
    const { document: saved } = await renamed.json()
    assert.equal(saved.title, '我的文档')
    assert.equal(saved.content, '# 新标题')
    assert.equal(saved.lastAccessedAt, before.lastAccessedAt)
    assert.equal((await patch({ content: '# 再次编辑' })).status, 200)
    assert.equal((await store.visit(duplicate.id)).title, '我的文档')
    assert.deepEqual(
      (
        await store.list({ tab: 'recent', sort: 'recent', query: '我的文档' })
      ).map(doc => doc.id),
      [duplicate.id],
    )
    await store.setFavorite(duplicate.id, true)
    const favorites = await store.list({
      tab: 'favorites',
      sort: 'created',
      query: '再次编辑',
    })
    assert.deepEqual(
      favorites.map(doc => doc.id),
      [duplicate.id],
    )
    await store.delete(duplicate.id)
    await assert.rejects(store.visit(duplicate.id), { status: 404 })
    for (const content of ['## 章节', '网络\n---', '前言\n# 结尾']) {
      const note = await importAsAlice('笔记.v2.MARKDOWN', content)
      assert.equal(note.title, '笔记.v2')
      assert.equal(note.content, content)
    }
    for (const [fileName, content] of [
      ['文档.pdf', '正文'],
      ['文档.docx', '正文'],
      ['笔记.md', ' \n\t'],
      ['笔记.md', '正文\u0000'],
      ['笔记.md', '\ud800'],
      ['笔记.md', '字'.repeat(200001)],
    ] as const) {
      assert.equal((await post(fileName, content)).status, 400)
    }
    const invalidBytes = new TextEncoder().encode(
      '{"fileName":"a.md","content":"x"}',
    )
    invalidBytes[invalidBytes.length - 3] = 0xff
    assert.equal((await postBody(invalidBytes)).status, 400)
    assert.equal((await postBody('{')).status, 400)
    const withoutType = await fetch(url + '/knowledge-docs/import', {
      method: 'POST',
      headers: {
        cookie: alice.cookie,
        origin: url,
        'X-Expected-User-Id': alice.userId,
      },
      body: new TextEncoder().encode(
        JSON.stringify({ fileName: 'compat.md', content: '# compat' }),
      ),
    })
    assert.equal(withoutType.status, 200)
    const imported = await withoutType.json()
    await fetch(url + '/knowledge-docs/' + imported.document.id, {
      method: 'DELETE',
      headers: {
        cookie: alice.cookie,
        origin: url,
        'X-Expected-User-Id': alice.userId,
      },
    })
  } finally {
    await server.close()
    await pools.db
      .delete(user)
      .where(inArray(user.id, [alice.userId, bob.userId]))
    await pools.close()
  }
})

test('同一运行只保存一次且删除不复活', async () => {
  const pools = await prepareBackendDatabase()
  const url = 'http://127.0.0.1:4298'
  const server = await startBackend({
    pools,
    baseURL: url,
    origins: [url],
    secret: 'backend-test-secret-at-least-32-characters',
    encryptionKey: randomBytes(32).toString('base64'),
    registrationOpen: true,
  })
  const suffix = randomUUID()
  const clients = [
    await registerClient(url, `${suffix}-a`),
    await registerClient(url, `${suffix}-b`),
  ]
  const first = documentsFor(
    {
      userId: (
        await (
          await fetch(`${url}/identity`, {
            headers: { cookie: clients[0]!.cookie },
          })
        ).json()
      ).userId,
    },
    pools.db,
  )
  const second = documentsFor(
    {
      userId: (
        await (
          await fetch(`${url}/identity`, {
            headers: { cookie: clients[1]!.cookie },
          })
        ).json()
      ).userId,
    },
    pools.db,
  )
  const connectionId = randomUUID()
  const modelEntryId = randomUUID()
  await pools.db.insert(modelConnections).values({
    id: connectionId,
    userId: first.owner.userId,
    providerId: 'local',
    providerName: 'Local',
    baseUrl: 'http://127.0.0.1/v1',
    encryptedApiKey: 'sealed',
    nonce: 'nonce',
  })
  await pools.db.insert(modelEntries).values({
    id: modelEntryId,
    userId: first.owner.userId,
    connectionId,
    providerId: 'local',
    providerName: 'Local',
    baseUrl: 'http://127.0.0.1/v1',
    modelId: 'model',
  })
  const run = {
    runId: randomUUID(),
    threadId: randomUUID(),
    anchorMessageId: null,
    outline: { modelEntryId, connectionId },
    document: { modelEntryId, connectionId },
  }
  try {
    await server.execution.withExecution(
      first.owner,
      run.threadId,
      async execution => {
        await first.register(run, execution.generation)
        const ids = [
          await first.save(run.runId, 'title', 'body', execution.generation),
          await first.save(
            run.runId,
            'changed',
            'changed',
            execution.generation,
          ),
        ]
        assert.equal(new Set(ids.map(result => result.documentId)).size, 1)
        assert.equal(
          (await first.savedDocument(run.runId))?.sourceType,
          'generated',
        )
        await assert.rejects(
          first.save(randomUUID(), 'title', 'body', execution.generation),
          { status: 404 },
        )
        for (const content of ['', 'a'.repeat(200001)])
          await assert.rejects(first.update(ids[0]!.documentId, content), {
            status: 400,
          })
        await first.rename(ids[0]!.documentId, '生成后改名')
        const updated = await first.update(
          ids[0]!.documentId,
          '# Edited 100%\nbody under_score drive\\file',
        )
        assert.equal(updated.title, '生成后改名')
        const retried = await first.save(
          run.runId,
          'changed',
          'changed',
          execution.generation,
        )
        assert.equal(
          (await first.visit(retried.documentId)).content,
          updated.content,
        )
        await assert.rejects(second.visit(ids[0]!.documentId), { status: 404 })
        await first.setFavorite(ids[0]!.documentId, true)
        assert.equal(
          (await first.list({ tab: 'favorites', sort: 'created', query: '' }))
            .length,
          1,
        )
        const later = { ...run, runId: randomUUID() }
        await first.register(later, execution.generation)
        await assert.rejects(
          first.save(later.runId, 'invalid', '', execution.generation),
          { status: 400 },
        )
        assert.equal(await first.savedDocument(later.runId), null)
        const newer = await first.save(
          later.runId,
          'second 1000',
          'underXscore drivefile',
          execution.generation,
        )
        const abandoned = randomUUID()
        await first.register({ ...run, runId: abandoned }, execution.generation)
        await first.requestCancellation(abandoned, 'running')
        await assert.rejects(
          first.save(abandoned, 'late', 'ignored', execution.generation),
          { status: 409 },
        )
        await first.updateRun(
          abandoned,
          { status: 'suspended' },
          execution.generation,
        )
        assert.equal((await first.getRun(abandoned))?.status, 'cancelling')
        assert.equal(await first.savedDocument(abandoned), null)
        assert.equal(
          await first.requestCancellation(later.runId, 'running'),
          undefined,
        )
        assert.equal((await first.getRun(later.runId))?.status, 'completed')
        const older = ids[0]!.documentId
        const api = (path: string, method = 'GET', client = clients[0]!) =>
          fetch(url + '/knowledge-docs' + path, {
            method,
            headers: {
              cookie: client.cookie,
              'X-Expected-User-Id': client.userId,
              origin: url,
            },
          })
        const order = async (query: string) =>
          (await (await api(query)).json()).documents.map(
            (doc: { id: string }) => doc.id,
          )
        assert.equal(
          (await api('/' + older + '/visit', 'POST', clients[1]!)).status,
          404,
        )
        assert.equal((await api('/' + older + '/visit', 'POST')).status, 200)
        assert.deepEqual(await order('?tab=recent'), [older, newer.documentId])
        assert.deepEqual(await order('?sort=created'), [
          newer.documentId,
          older,
        ])
        assert.deepEqual(await order('?tab=favorites'), [older])
        assert.deepEqual(await order('?q=edited'), [older])
        const literal = (q: string) => order('?q=' + encodeURIComponent(q))
        assert.deepEqual(
          {
            retry: retried,
            percent: await literal('100%'),
            underscore: await literal('under_score'),
            slash: await literal('drive\\file'),
          },
          {
            retry: ids[0],
            percent: [older],
            underscore: [older],
            slash: [older],
          },
        )
        assert.equal((await api('/' + newer.documentId, 'DELETE')).status, 204)
        await first.delete(older)
        await assert.rejects(
          first.save(run.runId, 'title', 'body', execution.generation),
          { status: 409 },
        )
      },
    )
    const list = await fetch(`${url}/knowledge-docs`, {
      headers: {
        cookie: clients[0]!.cookie,
        'X-Expected-User-Id': clients[0]!.userId,
      },
    })
    assert.equal(list.status, 200)
    assert.equal((await list.json()).documents.length, 0)
  } finally {
    await server.close()
    await pools.db.delete(user).where(
      inArray(
        user.email,
        clients.map(client => client.email),
      ),
    )
    await pools.close()
  }
})
