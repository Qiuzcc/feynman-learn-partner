import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test, { after, before } from 'node:test'
import { inArray } from 'drizzle-orm'
import type {
  SpeechSettingsResponse,
  SaveSpeechInput,
} from '@feynman-learn-partner/contracts'
import { startBackend } from '../../../src/api/server'
import { user } from '../../../src/db/schema'
import { createSpeechResolver } from '../../../src/services/settings/speech'
import { createCredentials } from '../../../src/services/settings/credentials'
import { prepareBackendDatabase, registerClient } from '../../helpers/backend'

const encryptionKey = randomBytes(32).toString('base64')
const url = 'http://127.0.0.1:4297'
const userIds: string[] = []
let pools: Awaited<ReturnType<typeof prepareBackendDatabase>>
let server: Awaited<ReturnType<typeof startBackend>>
const secret = 'synthetic-speech-key'
const bailian = { provider: 'bailian', workspaceId: 'ws-123', apiKey: secret }
const volcengine = { provider: 'volcengine', apiKey: 'synthetic-volc-key' }

before(async () => {
  pools = await prepareBackendDatabase()
  server = await startBackend({
    pools,
    baseURL: url,
    origins: [url],
    secret: 'backend-test-secret-at-least-32-characters',
    encryptionKey,
    registrationOpen: true,
  })
})

after(async () => {
  await server?.close()
  if (userIds.length)
    await pools.db.delete(user).where(inArray(user.id, userIds))
  await pools?.close()
})

async function client() {
  const { userId, cookie } = await registerClient(url)
  userIds.push(userId)
  const headers = { cookie, 'X-Expected-User-Id': userId, origin: url }
  const get = (path = '/settings/speech') => fetch(url + path, { headers })
  return {
    userId,
    get,
    put: (body: unknown, version?: number) =>
      fetch(url + '/settings/speech', {
        method: 'PUT',
        headers: {
          ...headers,
          'content-type': 'application/json',
          ...(version !== undefined && { 'if-match': `"${version}"` }),
        },
        body: JSON.stringify(body),
      }),
    async resolve() {
      const resolveSpeech = createSpeechResolver({
        db: pools.db,
        credentials: createCredentials(encryptionKey),
      })
      return resolveSpeech({ userId, resourceId: userId })
    },
  }
}

async function view(response: Response): Promise<SpeechSettingsResponse> {
  assert.equal(response.status, 200)
  const text = await response.text()
  assert.ok(!text.includes(secret) && !text.includes(volcengine.apiKey))
  assert.doesNotMatch(text, /wss:|encryptedApiKey|"apiKey"|"auth"|"model"/)
  return JSON.parse(text)
}

test('仅配置一家即可，切换保留另一家密钥', async () => {
  const a = await client()
  const initial = await view(await a.get())
  assert.equal(initial.active, null)
  assert.equal(initial.version, 0)
  assert.equal(initial.providers.length, 2)
  assert.ok(initial.providers.every(p => !p.configured))
  await assert.rejects(a.resolve(), { status: 409 })

  const first = await view(await a.put(bailian, 0))
  assert.equal(first.active, 'bailian')
  assert.deepEqual(
    first.providers.filter(p => p.configured).map(p => p.provider),
    ['bailian'],
  )
  const config = await a.resolve()
  assert.equal(
    config.endpoint,
    'wss://ws-123.cn-beijing.maas.aliyuncs.com/api-ws/v1/inference',
  )
  assert.equal(config.apiKey, secret)
  const second = await view(await a.put(volcengine, 1))
  const volc = second.providers.find(p => p.provider === 'volcengine')
  assert.equal(volc?.resourceId, 'volc.seedasr.sauc.duration')
  assert.equal(volc?.resourceId, volc?.defaultResourceId)
  const resourceId = 'volc.seedasr.sauc.concurrent'
  assert.ok(volc?.resourceOptions.some(option => option.id === resourceId))
  await view(await a.put({ provider: 'volcengine', resourceId }, 2))
  const back = await view(await a.put({ provider: 'bailian', apiKey: '  ' }, 3))
  assert.equal(back.active, 'bailian')
  assert.deepEqual(await a.resolve(), config)
  await view(await a.put({ provider: 'volcengine' }, 4))
  const resolved = await a.resolve()
  assert.equal(resolved.provider, 'volcengine')
  assert.equal(resolved.resourceId, resourceId)
  assert.equal(resolved.apiKey, volcengine.apiKey)
})

test('他人及设置响应不含密钥，凭据绑定用户与厂商', async () => {
  const a = await client()
  const b = await client()
  await view(await a.put(bailian, 0))
  const current = await view(await a.get())
  const other = await view(await b.get())
  assert.equal(other.active, null)
  assert.ok(!JSON.stringify(other).includes(bailian.workspaceId))
  const general = await (await a.get('/settings')).json()
  assert.equal(general.version, current.version)
  assert.ok(!JSON.stringify([current, other, general]).includes(secret))
  const stored = await pools.appPool.query(
    'select encrypted_api_key from app.speech_settings where user_id=$1 and provider=$2',
    [a.userId, 'bailian'],
  )
  const sealed = stored.rows[0].encrypted_api_key
  assert.ok(!sealed.includes(secret))
  const credentials = createCredentials(encryptionKey)
  const scope = { userId: a.userId, purpose: 'speech', id: 'bailian' } as const
  assert.equal(credentials.open(scope, sealed), secret)
  assert.throws(() => credentials.open({ ...scope, userId: b.userId }, sealed))
  assert.throws(() => credentials.open({ ...scope, id: 'volcengine' }, sealed))
  assert.equal(
    (await b.put({ provider: 'bailian', workspaceId: 'ws-2' }, 0)).status,
    400,
  )
})

test('拒绝自定义厂商、端点、模型、跨厂商字段和未知档位', async () => {
  const a = await client()
  // @ts-expect-error 工作空间只能随百炼设置提交
  const invalidWrite: SaveSpeechInput = {
    provider: 'volcengine',
    apiKey: secret,
    workspaceId: 'ws-test',
  }
  const writes = [
    { ...bailian, provider: 'custom' },
    { ...bailian, endpoint: 'wss://invalid.test' },
    { ...volcengine, model: 'custom' },
    invalidWrite,
    { ...volcengine, resourceId: 'invalid' },
  ]
  const statuses = []
  for (const input of writes) statuses.push((await a.put(input, 0)).status)
  assert.deepEqual(statuses, [400, 400, 400, 400, 400])
  const initial = await view(await a.get())
  for (const input of [
    { provider: 'bailian', apiKey: secret },
    { ...bailian, apiKey: ' ' },
    { ...volcengine, apiKey: '' },
    { ...bailian, resourceId: 'volc.seedasr.sauc.duration' },
    { ...volcengine, auth: 'Bearer' },
    { ...volcengine, sampleRate: 8000 },
    ...['a.b', 'a/b', 'a@b', '-ws', 'ws-', 'a'.repeat(64)].map(workspaceId => ({
      ...bailian,
      workspaceId,
    })),
  ])
    assert.equal((await a.put(input, 0)).status, 400)
  assert.deepEqual(await view(await a.get()), initial)
  const settings = await pools.appPool.query(
    'select version from app.user_settings where user_id=$1',
    [a.userId],
  )
  assert.equal(settings.rowCount, 0)
})

test('旧版本或没有 If-Match 时不覆盖语音设置', async () => {
  const a = await client()
  const saved = await view(await a.put(volcengine, 0))
  assert.equal((await a.put(bailian, 0)).status, 409)
  assert.equal((await a.put(bailian)).status, 400)
  assert.deepEqual(await view(await a.get()), saved)
})
