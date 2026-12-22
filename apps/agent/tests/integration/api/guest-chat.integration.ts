import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID, randomBytes } from 'node:crypto'
import { guestSession } from '../../helpers/guest'
import { prepareIdentityDatabase } from '../../helpers/postgres'
import { startProviders } from '../../helpers/providers'
import { startBackend } from '../../../src/api/server'
import { readPublicServices } from '../../../src/config/public-services'
test('游客首问、重复提交、限额与历史', async t => {
  const pools = await prepareIdentityDatabase(),
    provider = await startProviders()
  const baseURL = 'http://127.0.0.1:4297'
  let calls = 0
  const publicServices = readPublicServices({
    BACKEND_PUBLIC_MODEL_PROVIDER: 'deepseek',
    BACKEND_PUBLIC_MODEL_ID: 'deepseek-flash',
    BACKEND_PUBLIC_MODEL_API_KEY: 'test',
    BACKEND_PUBLIC_MODEL_USER_DAILY_CALLS: '1',
  })
  const options = {
    pools,
    baseURL,
    origins: [baseURL],
    secret: randomBytes(32).toString('hex'),
    encryptionKey: randomBytes(32).toString('base64'),
    observabilityEnabled: false,
    publicServices,
    publicFetchImpl: async (_: unknown, init?: RequestInit) => {
      calls++
      return fetch(provider.url + '/chat/completions', init)
    },
  }
  const server = await startBackend(options)
  const g = await guestSession(options)
  t.after(async () => {
    await server.close()
    await provider.close()
    await pools.appPool.query('delete from auth."user" where id=$1', [g.id])
    await pools.close()
  })
  const post = (path: string, data: object) =>
    fetch(baseURL + path, {
      method: 'POST',
      headers: {
        origin: baseURL,
        cookie: g.cookie,
        'X-Expected-User-Id': g.id,
        'content-type': 'application/json',
      },
      body: JSON.stringify(data),
    })
  const res = await post('/conversations', {})
  assert.equal(res.status, 201)
  const thread = (await res.json()).conversation.id
  const id = randomUUID(),
    msg = { id, role: 'user', parts: [{ type: 'text', text: 'hello' }] }
  const chat = (extra = {}) =>
    post('/chat/personalAssistant', {
      messages: [msg],
      memory: { thread },
      ...extra,
    })
  assert.equal((await chat({ memory: { thread, options: {} } })).status, 400)
  const first = await chat()
  assert.equal(first.status, 200)
  assert.equal(
    (await first.text())
      .split('\n')
      .filter(s => s.startsWith('data: {'))
      .map(s => JSON.parse(s.slice(6)).delta ?? '')
      .join(''),
    'reply:deepseek-flash',
  )
  assert.equal(calls, 1)
  const duplicate = await chat()
  assert.equal(duplicate.status, 409)
  assert.equal((await duplicate.json()).code, 'message_already_accepted')
  const edit = await chat({
    replaceFromMessageId: id,
    messages: [{ ...msg, id: randomUUID() }],
  })
  assert.equal(edit.status, 429)
  assert.equal((await edit.json()).code, 'public_quota_exhausted')
  assert.equal(calls, 1)
})
