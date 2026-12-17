import assert from 'node:assert/strict'
import test from 'node:test'
import { startFixture, credentials } from '../../helpers/auth'
import { bootstrapFirstUser } from '../../../src/auth/first-user'

test('关闭注册时仅本机可创建第一个账户，并发初始化只有一次成功', async t => {
  const f = await startFixture()
  t.after(f.close)
  const client = await f.client()
  const inputs = [credentials(), credentials()]
  for (const input of inputs) f.emails.add(input.email)
  const pool = f.pools.appPool
  const count = async () =>
    (await pool.query('select count(*)::int as n from auth."user"')).rows[0].n
  assert.equal(await count(), 0, '需要空的隔离测试库')
  assert.ok(!(await client.post('sign-up/email', credentials())).ok())
  const input = inputs[0]!
  await assert.rejects(
    bootstrapFirstUser(pool, { ...f.options, registrationOpen: true }, input),
  )
  await assert.rejects(
    bootstrapFirstUser(pool, f.options, { ...input, password: '' }),
  )
  assert.equal(await count(), 0)
  const results = await Promise.allSettled(
    inputs.map(i => bootstrapFirstUser(pool, f.options, i)),
  )
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1)
  assert.equal(await count(), 1)
  const winner = inputs[results.findIndex(r => r.status === 'fulfilled')]!
  assert.ok((await client.post('sign-in/email', winner)).ok())
  assert.ok(!(await client.post('sign-up/email', credentials())).ok())
  await assert.rejects(bootstrapFirstUser(pool, f.options, credentials()))
})
