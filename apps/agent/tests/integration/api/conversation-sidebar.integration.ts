import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { prepareBackendDatabase } from '../../helpers/backend'
import { createPostgresStorage } from '../../../src/mastra/storage/postgres'
import { sidebarFor } from '../../../src/services/conversation/sidebar'

test('filter before paging, equal timestamps and folder ownership', async t => {
  const pools = await prepareBackendDatabase()
  const id = randomUUID(),
    folder = randomUUID()
  const owner = { userId: id, resourceId: id, kind: 'member' as const }
  const q = pools.appPool.query.bind(pools.appPool)
  t.after(async () => {
    await q('delete from mastra.mastra_threads where "resourceId"=$1', [id])
    await q('delete from auth."user" where id=$1', [id])
    await pools.close()
  })
  await createPostgresStorage(pools).init()
  await q(
    'insert into auth."user"(id,name,email,email_verified) values($1,$1,$2,false)',
    [id, id + '@test.invalid'],
  )
  await q(
    'insert into app.conversation_folders(id,user_id,name) values($1,$2,$1)',
    [folder, id],
  )
  await q(
    `insert into mastra.mastra_threads(id,"resourceId",title,metadata,"createdAt","updatedAt","updatedAtZ") select $1::text||n,$1::text,'','{"fallbackTitle":"preview"}',now(),now(),now() from generate_series(1,63) n`,
    [id],
  )
  await q(
    'insert into app.conversation_organization(user_id,thread_id,folder_id,pinned_at) values ($1,$2,$4,null),($1,$3,$4,now())',
    [id, id + '1', id + '2', folder],
  )
  const api = sidebarFor(pools.db)
  const snap = await api.snapshot(owner)
  assert.equal(snap.latestThreadId, id + '9')
  assert.deepEqual(
    snap.folders.map(f => [f.count, f.totalCount]),
    [[1, 2]],
  )
  assert.equal(snap.pinned[0]?.folderId, folder)
  assert.equal(snap.pinned[0]?.conversation.title, 'preview')
  let page = snap.ungrouped
  const ids: string[] = [],
    sizes: number[] = []
  while (true) {
    sizes.push(page.items.length)
    ids.push(...page.items.map(r => r.conversation.id))
    if (!page.nextCursor) break
    assert.ok(sizes.length < 4)
    await assert.rejects(
      api.page(owner, { cursor: page.nextCursor, folderId: folder }),
      { status: 400 },
    )
    page = await api.page(owner, { cursor: page.nextCursor })
  }
  assert.deepEqual(sizes, [30, 30, 1])
  assert.equal(new Set(ids).size, 61)
  assert.equal((await api.page(owner, { folderId: folder })).items.length, 1)
})
