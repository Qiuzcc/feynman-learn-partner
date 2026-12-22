import assert from 'node:assert/strict'
import test from 'node:test'
import { prepareIdentityDatabase } from '../../helpers/postgres'
import { seedGuest } from '../../helpers/guest'
import { readPublicServices } from '../../../src/config/public-services'
import {
  ensurePublicBinding,
  publicModel,
  publicSearch,
} from '../../../src/services/settings/public-services'
import { createUsage } from '../../../src/services/guest/usage'
import { publicFetch } from '../../../src/services/guest/metered-fetch'
test('只读绑定、轮换和按实际请求计量', async t => {
  const pools = await prepareIdentityDatabase()
  const { db, appPool } = pools,
    owner = await seedGuest(db)
  t.after(async () => {
    await appPool.query('delete from auth."user" where id=$1', [owner.userId])
    await pools.close()
  })
  const config = readPublicServices({
    BACKEND_PUBLIC_MODEL_PROVIDER: 'deepseek',
    BACKEND_PUBLIC_MODEL_ID: 'deepseek-flash',
    BACKEND_PUBLIC_MODEL_API_KEY: 'fake',
    BACKEND_PUBLIC_SEARCH_PROVIDER: 'bailian',
    BACKEND_PUBLIC_SEARCH_API_KEY: 'fake',
    BACKEND_PUBLIC_SEARCH_WORKSPACE_ID: 'test',
  })
  const bind = () =>
    db.transaction(tx => ensurePublicBinding(tx, owner.userId, config))
  const [a, b] = await Promise.all([bind(), bind()])
  assert.deepEqual(a, b)
  config.model!.apiKey = 'rotated'
  assert.equal((await publicModel(db, owner, a, config)).apiKey, 'rotated')
  assert.equal(
    (
      await appPool.query(
        'select encrypted_api_key from app.model_connections where id=$1',
        [a.connectionId],
      )
    ).rows[0].encrypted_api_key,
    null,
  )
  await assert.rejects(publicModel(db, { ...owner, kind: 'member' }, a, config))
  await assert.rejects(
    publicModel(db, owner, { ...a, connectionId: 'fake' }, config),
  )
  let count = 0
  const transport: typeof fetch = async () => {
    count++
    return Response.json({})
  }
  const usage = createUsage(db, config)
  config.limits.model.user = 1
  const request = publicFetch(owner, 'model', usage, transport)
  assert.equal(count, 0)
  await request('https://api.deepseek.com')
  await assert.rejects(request('https://api.deepseek.com'), {
    code: 'public_quota_exhausted',
  })
  const search = publicSearch(owner, config, usage, transport)!
  config.limits.search.user = 1
  await assert.rejects(search.search({ query: 'test', count: 1 }), {
    code: 'public_quota_exhausted',
  })
  assert.equal(count, 1)
  config.limits.search.user = 2
  await assert.rejects(search.search({ query: 'test', count: 1 }))
  assert.equal(count, 2)
  assert.equal(await usage.available(owner, 'search'), true)
  config.model = null
  await assert.rejects(publicModel(db, owner, a, config))
})
