import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { request } from 'playwright'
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

test('同主机不同端口共享 Cookie 存储时，开发与自托管可以独立登录和退出', async t => {
  const host = await startFixture()
  const client = await request.newContext()
  let dev: Awaited<ReturnType<typeof startBackend>> | undefined
  t.after(async () => {
    await client.dispose()
    await dev?.close()
    await host.close()
  })
  const listener = createServer().listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const address = listener.address()
  await new Promise<void>(resolve => listener.close(() => resolve()))
  assert.ok(address && typeof address === 'object')
  const url = 'http://127.0.0.1:' + address.port
  dev = await startBackend({
    ...host.options,
    baseURL: url,
    origins: [url],
    secret: randomBytes(32).toString('hex'),
    cookiePrefix: 'feynman-dev',
  })
  async function signup(origin: string) {
    const data = credentials()
    host.emails.add(data.email)
    const response = await client.post(origin + '/auth/sign-up/email', {
      headers: { origin },
      data,
    })
    assert.equal(response.status(), 200)
    return { origin, data, id: (await response.json()).user.id as string }
  }
  const a = await signup(host.url)
  const b = await signup(url)
  const names = (await client.storageState()).cookies.map(cookie => cookie.name)
  assert.ok(names.includes('better-auth.session_token'))
  assert.ok(names.includes('feynman-dev.session_token'))
  async function check({ origin, id }: typeof a) {
    const res = await client.get(origin + '/identity', { headers: { origin } })
    assert.equal(res.status(), 200)
    assert.equal((await res.json()).userId, id)
  }
  async function logout({ origin, id }: typeof a) {
    const res = await client.post(origin + '/auth/sign-out', {
      headers: { origin, 'X-Expected-User-Id': id },
      data: {},
    })
    assert.equal(res.status(), 200)
    assert.equal((await client.get(origin + '/identity')).status(), 401)
  }
  await check(a)
  await check(b)
  await logout(b)
  await check(a)
  const login = await client.post(url + '/auth/sign-in/email', {
    headers: { origin: url },
    data: b.data,
  })
  assert.equal(login.status(), 200)
  await logout(a)
  await check(b)
})
