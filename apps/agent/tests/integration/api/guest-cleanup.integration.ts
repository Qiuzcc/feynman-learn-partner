import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { seedGuest } from '../../helpers/guest'
import { prepareIdentityDatabase } from '../../helpers/postgres'
import { createGuestCleanup } from '../../../src/services/guest/cleanup'
import { guestStorage } from '../../../src/mastra/storage/guest-cleanup'
import { createUsage } from '../../../src/services/guest/usage'
import { readPublicServices } from '../../../src/config/public-services'
import { createPostgresStorage } from '../../../src/mastra/storage/postgres'
test('多实例只回收过期游客的应用记录和 Mastra 数据', async t => {
  const pools = await prepareIdentityDatabase()
  const { db, appPool } = pools
  const store = createPostgresStorage(pools)
  await store.init()
  const a = await seedGuest(db),
    b = await seedGuest(db)
  t.after(async () => {
    await appPool.query(
      'delete from mastra.mastra_threads where "resourceId" in ($1,$2)',
      [a.userId, b.userId],
    )
    await appPool.query('delete from auth."user" where id in ($1,$2)', [
      a.userId,
      b.userId,
    ])
    await store.close()
    await pools.close()
  })
  for (const o of [a, b])
    await appPool.query(
      'insert into mastra.mastra_threads(id,"resourceId",title,"createdAt","updatedAt") values($1,$2,$1,now(),now())',
      [randomUUID(), o.userId],
    )
  await appPool.query(
    "update app.guest_workspaces set last_active_at=now()-interval '8 days' where user_id=$1",
    [a.userId],
  )
  const create = () =>
    createGuestCleanup(
      db,
      guestStorage,
      createUsage(db, readPublicServices({})),
    )
  const runs = await Promise.all([create().runOnce(), create().runOnce()])
  assert.ok(runs[0] + runs[1] >= 1)
  const rows = await appPool.query(
    'select id from auth."user" where id in ($1,$2)',
    [a.userId, b.userId],
  )
  assert.deepEqual(rows.rows, [{ id: b.userId }])
  assert.deepEqual(
    (
      await appPool.query(
        'select "resourceId" from mastra.mastra_threads where "resourceId" in ($1,$2)',
        [a.userId, b.userId],
      )
    ).rows,
    [{ resourceId: b.userId }],
  )
})
