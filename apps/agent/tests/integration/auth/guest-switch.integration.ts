import test from 'node:test'
import assert from 'node:assert/strict'
import { credentials, startFixture } from '../../helpers/auth'
import { guestSession } from '../../helpers/guest'
test('游客切换只在成功时撤销，拒绝跨页旧请求与个人设置', async t => {
  const f = await startFixture()
  t.after(f.close)
  const g = await guestSession(f.options)
  f.emails.add(g.email)
  const call = (path: string, body?: object, id = g.id) =>
    fetch(f.url + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        cookie: g.cookie,
        origin: f.url,
        'content-type': 'application/json',
        'X-Expected-User-Id': id,
      },
      ...(body && { body: JSON.stringify(body) }),
    })
  assert.equal((await call('/identity')).status, 200)
  for (const path of ['/auth/list-sessions', '/settings', '/settings/speech'])
    assert.equal((await call(path)).status, 403, path)
  for (const path of [
    '/auth/update-user',
    '/auth/revoke-session',
    '/auth/change-password',
  ])
    assert.equal((await call(path, {})).status, 403)
  assert.equal((await call('/auth/sign-in/anonymous', {})).status, 404)
  const input = credentials()
  f.emails.add(input.email)
  assert.equal((await call('/auth/sign-up/email', input, 'stale')).status, 409)
  assert.equal((await call('/auth/sign-in/email', input)).ok, false)
  assert.equal((await call('/identity')).status, 200)
  const result = await call('/auth/sign-up/email', input)
  assert.equal(result.status, 200)
  assert.equal((await call('/identity')).status, 401)
  const memberCookie = result.headers
    .getSetCookie()
    .map(v => v.split(';')[0])
    .join('; ')
  const guest = await fetch(f.url + '/guest-sessions', {
    method: 'POST',
    headers: {
      cookie: memberCookie,
      origin: f.url,
      'content-type': 'application/json',
    },
    body: '{}',
  })
  assert.equal(guest.status, 409)
  assert.equal(guest.headers.has('set-cookie'), false)
  const next = await fetch(f.url + '/identity', {
    headers: {
      cookie: memberCookie,
    },
  })
  assert.equal((await next.json()).kind, 'member')
})
test('切换事务失败不下发新 Cookie 并保留旧会话', async t => {
  const f = await startFixture()
  t.after(f.close)
  const g = await guestSession(f.options)
  const input = credentials()
  f.emails.add(g.email)
  f.emails.add(input.email)
  const client = await f.client()
  await client.post('sign-up/email', input)
  const db = f.pools.appPool
  const headers = {
    origin: f.url,
    cookie: g.cookie,
    'X-Expected-User-Id': g.id,
    'content-type': 'application/json',
  }
  const failure = t.mock.method(f.pools.db, 'transaction', async () => {
    throw Error('rollback')
  })
  try {
    const r = await fetch(f.url + '/auth/sign-in/email', {
      method: 'POST',
      headers,
      body: JSON.stringify(input),
    })
    assert.equal(r.ok, false)
    assert.equal(r.headers.has('set-cookie'), false)
  } finally {
    failure.mock.restore()
  }
  assert.equal((await fetch(f.url + '/identity', { headers })).status, 200)
  assert.equal(
    (
      await db.query(
        'select s.id from auth.session s join auth."user" u on s.user_id=u.id where u.email=$1',
        [input.email],
      )
    ).rowCount,
    1,
  )
})

test('失效的匿名 Cookie 仅允许匹配本人身份的退出', async t => {
  const f = await startFixture()
  t.after(f.close)
  const g = await guestSession(f.options)
  f.emails.add(g.email)
  await f.pools.appPool.query(
    "update app.guest_workspaces set last_active_at=now()-interval '8 days' where user_id=$1",
    [g.id],
  )
  const call = (path: string, id = g.id) =>
    fetch(f.url + path, {
      headers: {
        cookie: g.cookie,
        origin: f.url,
        'content-type': 'application/json',
        'X-Expected-User-Id': id,
      },
      ...(path === '/auth/sign-out' ? { method: 'POST', body: '{}' } : {}),
    })
  assert.equal((await (await call('/auth/get-session')).json()).user.id, g.id)
  assert.equal((await call('/identity')).status, 401)
  assert.equal((await call('/conversations')).status, 401)
  assert.equal((await call('/auth/sign-out', 'wrong')).ok, false)
  const logout = await call('/auth/sign-out')
  assert.equal(logout.status, 200)
  assert.ok(logout.headers.has('set-cookie'))
  assert.equal(await (await call('/auth/get-session')).json(), null)
})
