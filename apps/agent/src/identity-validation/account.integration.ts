import assert from 'node:assert/strict'
import test from 'node:test'
import { credentials, startFixture } from './fixture'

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
