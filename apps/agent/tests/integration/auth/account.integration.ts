import assert from 'node:assert/strict'
import test from 'node:test'
import { sql } from 'drizzle-orm'

test('改密最后写入失败时保留两端会话和旧密码', async t => {
  const f = await startFixture(true)
  t.after(f.close)
  const a = await f.client(),
    b = await f.client()
  const input = credentials()
  assert.ok((await a.post('sign-up/email', input)).ok())
  assert.ok((await b.post('sign-in/email', input)).ok())
  const id = (await a.current()).user.id
  assert.match(id, /^[a-zA-Z0-9_-]+$/)
  const constraint = sql.identifier(`fail_${crypto.randomUUID()}`)
  await f.pools.db.execute(
    sql`alter table auth.session add constraint ${constraint} check (user_id <> ${sql.raw(`'${id}'`)}) not valid`,
  )
  const errorLog = t.mock.method(console, 'error', () => {})
  try {
    const response = await a.post('change-password', {
      currentPassword: input.password,
      newPassword: crypto.randomUUID(),
    })
    assert.ok(!response.ok())
  } finally {
    errorLog.mock.restore()
    await f.pools.db.execute(
      sql`alter table auth.session drop constraint ${constraint}`,
    )
  }
  assert.ok(await a.current())
  assert.ok(await b.current())
  const third = await f.client()
  assert.ok((await third.post('sign-in/email', input)).ok())
})
import { credentials, startFixture } from '../../helpers/auth'

test('昵称同步，改密只撤销本人其他设备，错误密码不影响会话', async t => {
  const f = await startFixture(true)
  t.after(f.close)
  const input = credentials()
  const a = await f.client(),
    b = await f.client(),
    other = await f.client()
  assert.ok((await a.post('sign-up/email', input)).ok())
  assert.ok((await b.post('sign-in/email', input)).ok())
  assert.ok((await other.post('sign-up/email', credentials())).ok())
  const states = () =>
    Promise.all([a, b, other].map(async c => !!(await c.current())))
  const id = (await a.current()).user.id
  assert.equal((await a.post('update-user', { name: '新昵称' })).status(), 200)
  assert.equal((await b.current()).user.name, '新昵称')
  assert.equal((await a.post('update-user', { image: 'test' })).status(), 400)
  const newPassword = crypto.randomUUID()
  assert.ok(
    !(
      await a.post('change-password', {
        currentPassword: crypto.randomUUID(),
        newPassword,
      })
    ).ok(),
  )
  assert.deepEqual(await states(), [true, true, true])
  assert.ok(
    (
      await a.post('change-password', {
        currentPassword: input.password,
        newPassword,
        revokeOtherSessions: false,
      })
    ).ok(),
  )
  assert.deepEqual(await states(), [true, false, true])
  assert.equal((await a.current()).user.id, id)
  assert.ok(!(await b.post('sign-in/email', input)).ok())
  assert.ok(
    (await b.post('sign-in/email', { ...input, password: newPassword })).ok(),
  )
  const sessions = await (await a.http.get('/auth/list-sessions')).json()
  const currentId = (await a.current()).session.id
  const device = sessions.find((s: { id: string }) => s.id !== currentId)
  assert.ok((await a.post('revoke-session', { token: device.token })).ok())
  assert.deepEqual(await states(), [true, false, true])
})
