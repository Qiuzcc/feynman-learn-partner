import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { prepareIdentityDatabase, databaseEnv } from '../../helpers/postgres'
import { createDatabasePools } from '../../../src/db/pools'
import { seedGuest } from '../../helpers/guest'
import { readPublicServices } from '../../../src/config/public-services'
import { createUsage } from '../../../src/services/guest/usage'
test('多实例争抢、重放、已发与未发送租约回收', async t => {
  const pools = await prepareIdentityDatabase(),
    other = createDatabasePools(databaseEnv)
  const { db, appPool } = pools
  const a = await seedGuest(db),
    b = await seedGuest(db)
  const config = readPublicServices({
    BACKEND_PUBLIC_MODEL_PROVIDER: 'deepseek',
    BACKEND_PUBLIC_MODEL_ID: 'deepseek-flash',
    BACKEND_PUBLIC_MODEL_API_KEY: 'fake',
  })
  const reset = async () => {
    await appPool.query(
      'delete from app.public_usage_reservations;delete from app.public_usage_daily',
    )
  }
  await reset()
  t.after(async () => {
    await reset()
    await appPool.query('delete from auth."user" where id in ($1,$2)', [
      a.userId,
      b.userId,
    ])
    await other.close()
    await pools.close()
  })
  config.limits.model.global = 1
  const usage = createUsage(db, config)
  const results = await Promise.allSettled([
    usage.reserve(a, 'model', 1, randomUUID()),
    createUsage(other.db, config).reserve(b, 'model', 1, randomUUID()),
  ])
  assert.equal(results.filter(x => x.status === 'fulfilled').length, 1)
  assert.equal(
    results.find(x => x.status === 'rejected')?.reason.scope,
    'global',
  )
  const first = results.find(x => x.status === 'fulfilled')!.value
  await usage.markSent(first.callId)
  await assert.rejects(usage.markSent(first.callId))
  await usage.settle(first.callId, 1)
  await usage.settle(first.callId, 0)
  const total = async () =>
    (
      await appPool.query(
        "select used,reserved from app.public_usage_daily where scope='global'",
      )
    ).rows[0]
  assert.deepEqual(await total(), { used: 1, reserved: 0 })
  config.limits.model = { user: 2, global: 8 }
  await assert.rejects(usage.reserve(a, 'model', 1, first.callId))
  const winner = first.userId === a.userId ? a : b
  await assert.rejects(
    usage.reserveGroup(winner, 'model', [randomUUID(), randomUUID()]),
    { scope: 'user' },
  )
  const [one, two] = await usage.reserveGroup(winner === a ? b : a, 'model', [
    randomUUID(),
    randomUUID(),
  ])
  await usage.markSent(one!.callId)
  await appPool.query(
    "update app.public_usage_reservations set expires_at=now()-interval '1 second'",
  )
  assert.equal(await usage.recoverExpired(), 2)
  await assert.rejects(usage.markSent(two!.callId))
  assert.deepEqual(await total(), { used: 2, reserved: 0 })
  assert.equal(await usage.recoverExpired(), 0)
})
