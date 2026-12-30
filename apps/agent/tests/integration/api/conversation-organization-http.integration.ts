import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'
import { eq } from 'drizzle-orm'
import { user } from '../../../src/db/schema'
import { startProviders } from '../../helpers/providers'
import { prepareBackendDatabase, registerClient } from '../../helpers/backend'
import { startBackend } from '../../../src/api/server'

test('会话整理接口与旧列表兼容', async t => {
  const pools = await prepareBackendDatabase()
  const provider = await startProviders()
  const url = 'http://127.0.0.1:4283'
  const options = {
    pools,
    baseURL: url,
    origins: [url],
    secret: randomBytes(32).toString('hex'),
    encryptionKey: randomBytes(32).toString('base64'),
    registrationOpen: true,
    modelTester: async () => [
      { modelId: 'local', success: true as const },
      { modelId: 'other', success: true as const },
    ],
  }
  let server = await startBackend(options)
  const suffix = randomUUID()
  t.after(async () => {
    try {
      await server.close()
    } finally {
      try {
        await pools.db
          .delete(user)
          .where(eq(user.email, 'backend-' + suffix + '@test.invalid'))
      } finally {
        await provider.close()
        await pools.close()
      }
    }
  })
  const { cookie, userId } = await registerClient(url, suffix)
  const request = (
    path: string,
    method = 'GET',
    body?: unknown,
    version?: number,
  ) =>
    fetch(url + path, {
      method,
      headers: {
        origin: url,
        cookie,
        'X-Expected-User-Id': userId,
        'content-type': 'application/json',
        ...(version === undefined ? {} : { 'if-match': '"' + version + '"' }),
      },
      body: body === undefined ? null : JSON.stringify(body),
    })
  const base = '/conversations/organization'
  const id = randomUUID()
  await server.memory.createThread({
    threadId: id,
    resourceId: userId,
    title: 'Test',
  })
  const path = '/conversations/' + id + '/organization'
  const folders = base + '/folders'
  const created = await request(folders, 'POST', { name: '📁'.repeat(40) })
  assert.equal(created.status, 201)
  const folder = await created.json()
  assert.equal(
    (await request(folders, 'POST', { name: '📁'.repeat(41) })).status,
    400,
  )
  assert.equal((await request(folders, 'POST', { name: '   ' })).status, 400)
  assert.equal(
    (await request(folders + '/' + folder.id, 'PATCH', { name: 'Learn' }))
      .status,
    200,
  )
  assert.equal((await request(folders, 'POST', { name: 'learn' })).status, 409)
  assert.equal(
    (await request(path, 'PUT', { action: 'move', folderId: folder.id }))
      .status,
    200,
  )
  assert.equal((await (await request(path)).json()).folderId, folder.id)
  assert.equal(
    (await (await request(base + '/threads?folderId=' + folder.id)).json())
      .items[0].conversation.id,
    id,
  )
  assert.equal(
    (await request(path, 'PUT', { action: 'pin', pinned: true })).status,
    200,
  )
  assert.equal(
    (await (await request(base + '/sidebar')).json()).pinned[0].folderId,
    folder.id,
  )
  for (const query of ['userId=x', 'limit=0', 'limit=101', 'cursor=bad'])
    assert.equal((await request(base + '/threads?' + query)).status, 400)
  assert.equal((await request(path, 'PUT', { action: 'invalid' })).status, 400)
  assert.equal(
    (await request('/conversations/' + randomUUID() + '/organization')).status,
    404,
  )
  assert.deepEqual(
    Object.keys(await (await request('/conversations')).json()),
    ['conversations'],
  )
  assert.equal((await request(folders + '/' + folder.id, 'DELETE')).status, 204)
  assert.equal((await request('/conversations/' + id, 'DELETE')).status, 204)
  assert.equal(
    (
      await pools.appPool.query(
        'select 1 from app.conversation_organization where thread_id=$1',
        [id],
      )
    ).rowCount,
    0,
  )
})
