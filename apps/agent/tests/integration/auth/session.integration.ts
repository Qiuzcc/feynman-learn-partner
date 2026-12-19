import assert from 'node:assert/strict'
import test from 'node:test'
import { startFixture, credentials } from '../../helpers/auth'
import { startBackend } from '../../../src/api/server'

test('重启后恢复原用户，重复邮箱不新增用户，退出与过期立即生效', async t => {
  const f = await startFixture(true)
  t.after(f.close)
  const input = credentials()
  const a = await f.client()
  const b = await f.client()
  const signup = await a.post('sign-up/email', input)
  assert.equal(signup.status(), 200)
  const cookie = signup
    .headersArray()
    .find(
      header =>
        header.name.toLowerCase() === 'set-cookie' &&
        header.value.split('=')[0]?.endsWith('session_token'),
    )
  assert.ok(cookie)
  const attributes = cookie.value
    .toLowerCase()
    .split(';')
    .slice(1)
    .map(value => value.trim())
  for (const attribute of ['httponly', 'secure', 'samesite=none'])
    assert.ok(attributes.includes(attribute), attribute)
  const id = (await signup.json()).user.id
  assert.ok(id)
  assert.equal(
    (
      await f.pools.appPool.query(
        'select id from auth.session where user_id=$1',
        [id],
      )
    ).rowCount,
    1,
  )
  await f.restart()
  assert.equal((await a.current())?.user.id, id)
  assert.ok(!(await b.post('sign-up/email', input)).ok())
  assert.equal(
    (
      await f.pools.appPool.query('select id from auth."user" where email=$1', [
        input.email,
      ])
    ).rowCount,
    1,
  )
  assert.ok(
    !(
      await b.post('sign-in/email', { ...input, password: crypto.randomUUID() })
    ).ok(),
  )
  assert.equal(await b.current(), null)
  assert.ok((await b.post('sign-in/email', input)).ok())
  assert.ok((await a.post('revoke-other-sessions', {})).ok())
  assert.equal(await b.current(), null)
  assert.ok((await a.post('sign-out', {})).ok())
  assert.equal(await a.current(), null)
  assert.ok((await a.post('sign-in/email', input)).ok())
  await f.pools.appPool.query(
    "update auth.session set expires_at=now() - interval '1 minute' where user_id=$1",
    [id],
  )
  assert.equal(await a.current(), null)
  await assert.rejects(startBackend({ ...f.options, secret: '' }), /secret/i)
})
