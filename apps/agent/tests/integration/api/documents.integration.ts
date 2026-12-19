import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'
import { inArray } from 'drizzle-orm'
import { user } from '../../../src/db/schema'
import { prepareBackendDatabase, registerClient } from '../../helpers/backend'
import { startBackend } from '../../../src/api/server'
import { documentsFor } from '../../../src/services/document/documents'
import { modelConnections, modelEntries } from '../../../src/db/schema'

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
        await assert.rejects(
          first.save(randomUUID(), 'title', 'body', execution.generation),
          { status: 404 },
        )
        for (const content of ['', 'a'.repeat(200001)])
          await assert.rejects(first.update(ids[0]!.documentId, content), {
            status: 400,
          })
        const updated = await first.update(
          ids[0]!.documentId,
          '# Edited 100%\nbody under_score drive\\file',
        )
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
