import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'
import { drizzle } from 'drizzle-orm/node-postgres'
import { prepareBackendDatabase, registerClient } from '../../helpers/backend'
import { seedGuest } from '../../helpers/guest'
import { startBackend } from '../../../src/api/server'
import {
  sidebarPage,
  sidebarSnapshot,
} from '../../../src/schemas/conversation-organization'
import { sidebarFor } from '../../../src/services/conversation/sidebar'

test('万条线程按区遍历与旧列表集合相同', async t => {
  const pools = await prepareBackendDatabase()
  const url = 'http://127.0.0.1:4287'
  const owners: string[] = []
  t.after(async () => {
    try {
      await pools.appPool.query(
        'delete from mastra.mastra_threads where "resourceId"=any($1::text[])',
        [owners],
      )
      await pools.appPool.query(
        'delete from auth."user" where id=any($1::text[])',
        [owners],
      )
    } finally {
      await pools.close()
    }
  })
  const server = await startBackend({
    pools,
    baseURL: url,
    origins: [url],
    secret: randomBytes(32).toString('hex'),
    encryptionKey: randomBytes(32).toString('base64'),
    registrationOpen: true,
  })
  try {
    const { cookie, userId } = await registerClient(url)
    owners.push(userId)
    const other = await seedGuest(pools.db)
    owners.push(other.userId)
    await server.memory.createThread({
      threadId: randomUUID(),
      resourceId: other.resourceId,
      title: 'private',
    })
    const ids = [randomUUID(), randomUUID(), randomUUID()]
    await pools.appPool.query(
      `insert into mastra.mastra_threads(id,"resourceId",title,metadata,"createdAt","updatedAt","updatedAtZ") select $1::text||n,$1::text,'学习笔记 '||n,'{}',now(),now()- (n%200)*interval '1 hour',now()- (n%200)*interval '1 hour' from generate_series(1,10000) n`,
      [userId],
    )
    await pools.appPool.query(
      'insert into app.conversation_folders(id,user_id,name) select x,$1,x from unnest($2::text[]) x',
      [userId, ids],
    )
    await pools.appPool.query(
      `insert into app.conversation_organization(user_id,thread_id,folder_id,pinned_at) select $1::text,$1::text||n,case when n<=3000 then $2::text else $3::text end,case when n<=10 then now() end from generate_series(1,6000) n`,
      [userId, ids[0], ids[1]],
    )
    // 批量导入后更新测试库统计，避免用空表估算万行查询。
    await pools.appPool.query(
      'analyze mastra.mastra_threads; analyze app.conversation_organization; analyze app.conversation_folders',
    )
    const base = '/conversations/organization'
    async function get(path: string, sample?: string) {
      const start = performance.now()
      const res = await fetch(url + path, {
        headers: { origin: url, cookie, 'X-Expected-User-Id': userId },
      })
      assert.equal(res.status, 200)
      const body = await res.text()
      if (sample)
        t.diagnostic(
          sample +
            ' ' +
            Buffer.byteLength(body) +
            ' bytes ' +
            (performance.now() - start).toFixed(1) +
            ' ms',
        )
      return JSON.parse(body)
    }
    const first = sidebarSnapshot.parse(await get(base + '/sidebar', 'first'))
    assert.equal(first.ungrouped.items.length, 30)
    assert.equal(first.pinned.length, 10)
    assert.ok(first.pinned.every(r => r.folderId === ids[0] && r.pinnedAt))
    assert.equal(first.folders.length, 3)
    assert.deepEqual(
      ids
        .map(id => first.folders.find(f => f.id === id))
        .map(f => [f?.count, f?.totalCount]),
      [
        [2990, 3000],
        [3000, 3000],
        [0, 0],
      ],
    )
    const allReturned = first.pinned.map(r => r.conversation.id)
    for (const folderId of [null, ...ids]) {
      let page = folderId === null ? first.ungrouped : undefined
      let count = 0
      do {
        if (!page || count > 0) {
          const query = new URLSearchParams({ limit: '100' })
          if (folderId) query.set('folderId', folderId)
          if (page?.nextCursor) query.set('cursor', page.nextCursor)
          page = sidebarPage.parse(
            await get(
              base + '/threads?' + query,
              count === 3630 ? 'deep' : undefined,
            ),
          )
        }
        for (const r of page.items) {
          assert.equal(r.folderId, folderId)
          assert.equal(r.pinnedAt, null)
          allReturned.push(r.conversation.id)
        }
        count += page.items.length
        assert.ok(allReturned.length <= 10000)
        if (page.nextCursor) assert.ok(page.items.length)
      } while (page.nextCursor)
      assert.equal(
        count,
        folderId === null
          ? 4000
          : first.folders.find(f => f.id === folderId)?.count,
      )
    }
    const legacyIds = (await get('/conversations', 'legacy')).conversations.map(
      (r: { id: string }) => r.id,
    )
    assert.equal(allReturned.length, 10000)
    assert.equal(new Set(allReturned).size, 10000)
    assert.deepEqual(new Set(allReturned), new Set(legacyIds))
    const queries: string[] = []
    const api = sidebarFor(
      drizzle(pools.appPool, {
        logger: {
          logQuery(query) {
            if (/^\s*select/i.test(query)) queries.push(query)
          },
        },
      }),
    )
    const owner = { userId, resourceId: userId, kind: 'member' as const }
    await api.snapshot(owner)
    assert.equal(queries.length, 4)
    queries.length = 0
    await api.page(owner, { folderId: ids[0]! })
    assert.equal(queries.length, 2)
    assert.doesNotMatch(queries.join(' '), /count\s*\(/i)
  } finally {
    await server.close()
  }
})
