import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { Memory } from '@mastra/memory'
import { prepareBackendDatabase } from '../../helpers/backend'
import { seedGuest } from '../../helpers/guest'
import { createPostgresStorage } from '../../../src/mastra/storage/postgres'
import { organizationFor } from '../../../src/services/conversation/organization'
import { sidebarFor } from '../../../src/services/conversation/sidebar'
test('organization preserves timestamps and ownership', async t => {
  const pools = await prepareBackendDatabase(),
    db = pools.db,
    owner = await seedGuest(db),
    other = await seedGuest(db)
  const storage = createPostgresStorage(pools)
  await storage.init()
  const memory = new Memory({ storage })
  const id = randomUUID()
  t.after(async () => {
    await memory.deleteThread(id)
    await pools.appPool.query('delete from auth."user" where id in ($1,$2)', [
      owner.userId,
      other.userId,
    ])
    await pools.close()
  })
  const thread = await memory.createThread({
    resourceId: owner.resourceId,
    threadId: id,
    title: 'Title',
  })
  const api = organizationFor({ db, memory })
  const folder = await api.createFolder(owner, ' Backend ')
  assert.equal(folder.name, 'Backend')
  await assert.rejects(api.createFolder(owner, 'backend'), { status: 409 })
  await assert.rejects(api.removeFolder(other, folder.id), { status: 404 })
  const pin = (pinned: boolean) =>
    api.organize(owner, id, { action: 'pin', pinned })
  const move = () =>
    api.organize(owner, id, { action: 'move', folderId: folder.id })
  await move()
  const first = await pin(true)
  assert.ok(first.pinnedAt)
  assert.equal((await pin(true)).pinnedAt, first.pinnedAt)
  assert.equal((await pin(false)).folderId, folder.id)
  await pin(true)
  assert.equal((await move()).pinnedAt, null)
  await pin(true)
  await api.removeFolder(owner, folder.id)
  const row = await sidebarFor(db).one(owner, id)
  assert.ok(row.pinnedAt)
  assert.equal(row.folderId, null)
  assert.equal(row.conversation.updatedAt, thread.updatedAt.toISOString())
  await pin(false)
  const f = await api.createFolder(owner, 'race')
  await Promise.all([
    api
      .organize(owner, id, { action: 'move', folderId: f.id })
      .catch(e => assert.equal(e.status, 404)),
    api.removeFolder(owner, f.id),
  ])
  assert.equal((await sidebarFor(db).one(owner, id)).folderId, null)
})
