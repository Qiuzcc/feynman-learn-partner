import assert from 'node:assert/strict'
import test from 'node:test'
import { prepareIdentityDatabase } from '../../helpers/postgres'
import { seedGuest } from '../../helpers/guest'
import { ownerById } from '../../../src/auth/identity'
import {
  retireGuest,
  activateGuest,
} from '../../../src/services/guest/workspaces'
test('匿名工作区一旦失效就不能恢复', async t => {
  const pools = await prepareIdentityDatabase()
  const { db, appPool } = pools
  const guest = await seedGuest(db)
  const id = guest.userId
  t.after(async () => {
    await appPool.query('delete from auth."user" where id=$1', [id])
    await pools.close()
  })
  assert.deepEqual(await ownerById(db, id), guest)
  await db.transaction(tx => retireGuest(tx, id))
  assert.equal(await ownerById(db, id), null)
  await assert.rejects(db.transaction(tx => activateGuest(tx, id)))
  await appPool.query('delete from app.guest_workspaces where user_id=$1', [id])
  assert.equal(await ownerById(db, id), null)
})
