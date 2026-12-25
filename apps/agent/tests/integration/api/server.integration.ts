import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID, randomBytes } from 'node:crypto'
import { user } from '../../../src/db/schema'
import { inArray } from 'drizzle-orm'
import { prepareBackendDatabase, registerClient } from '../../helpers/backend'
import { startBackend, createBackendApp } from '../../../src/api/server'

test('服务缺少有效凭据主密钥时拒绝启动', async () => {
  const pools = await prepareBackendDatabase()
  try {
    for (const encryptionKey of [
      '',
      'invalid!',
      randomBytes(16).toString('base64'),
    ]) {
      assert.throws(() =>
        createBackendApp({
          pools,
          baseURL: 'http://127.0.0.1:4198',
          origins: [],
          secret: 'backend-test-secret-at-least-32-characters',
          encryptionKey,
        }),
      )
    }
  } finally {
    await pools.close()
  }
})

test('应用工厂直接处理认证请求并限制方法和路径', async t => {
  const pools = await prepareBackendDatabase()
  t.after(() => pools.close())
  const baseURL = 'http://127.0.0.1:4198'
  const { app } = createBackendApp({
    pools,
    baseURL,
    origins: [baseURL],
    secret: randomBytes(32).toString('hex'),
    encryptionKey: randomBytes(32).toString('base64'),
  })
  const session = await app.request(baseURL + '/auth/get-session')
  assert.equal(session.status, 200)
  assert.equal(await session.json(), null)

  const post = (path: string) =>
    app.request(baseURL + path, {
      method: 'POST',
      headers: { origin: baseURL, 'content-type': 'application/json' },
      body: '{}',
    })
  const invalid = await post('/auth/sign-in/email')
  assert.equal(invalid.status, 400)
  assert.equal((await invalid.json()).code, 'VALIDATION_ERROR')
  assert.equal((await post('/auth/sign-in/anonymous')).status, 404)
  assert.equal((await app.request(baseURL + '/auth/sign-in/email')).status, 404)
})

test('两端真实登录且只能访问白名单', async () => {
  const pools = await prepareBackendDatabase()
  const url = 'http://127.0.0.1:4198'
  const server = await startBackend({
    pools,
    baseURL: url,
    origins: [url],
    secret: 'backend-test-secret-at-least-32-characters',
    encryptionKey: randomBytes(32).toString('base64'),
    registrationOpen: true,
  })
  const suffix = randomUUID()
  const clients = [
    await registerClient(url, `${suffix}-web`),
    await registerClient(url, `${suffix}-desktop`),
  ]
  try {
    const statuses = []
    for (const client of clients)
      statuses.push(
        (await fetch(`${url}/identity`, { headers: { cookie: client.cookie } }))
          .status,
      )
    const anonymous = (await fetch(`${url}/identity`)).status
    const unknown = (
      await fetch(`${url}/api/agents`, {
        headers: { cookie: clients[0]!.cookie },
      })
    ).status
    const studio = (
      await fetch(`${url}/studio`, { headers: { cookie: clients[0]!.cookie } })
    ).status
    const preflight = await fetch(`${url}/auth/sign-in/email`, {
      method: 'OPTIONS',
      headers: { origin: url, 'access-control-request-method': 'POST' },
    })
    const revoked = await fetch(`${url}/auth/sign-out`, {
      method: 'POST',
      headers: {
        cookie: clients[1]!.cookie,
        'X-Expected-User-Id': clients[1]!.userId,
        origin: url,
      },
    })
    const afterRevoke = (
      await fetch(`${url}/identity`, {
        headers: { cookie: clients[1]!.cookie },
      })
    ).status
    assert.deepEqual(
      [
        ...statuses,
        anonymous,
        unknown,
        studio,
        preflight.status,
        afterRevoke,
        revoked.status,
      ],
      [200, 200, 401, 404, 404, 204, 401, 200],
    )
    assert.deepEqual(
      [
        (await fetch(`${url}/settings`)).status,
        (await fetch(`${url}/knowledge-docs`)).status,
      ],
      [401, 401],
    )
    assert.equal(preflight.headers.get('access-control-allow-origin'), url)
    assert.equal(
      preflight.headers.get('access-control-allow-credentials'),
      'true',
    )
    // 允许的前缀下，身份校验仍先于未匹配路由的 404。
    const missing = (headers: Record<string, string>) =>
      fetch(url + '/settings/unknown', { headers })
    const { cookie, userId } = clients[0]!
    assert.equal((await missing({})).status, 401)
    assert.equal(
      (await missing({ cookie, 'X-Expected-User-Id': 'stale' })).status,
      409,
    )
    assert.equal(
      (await missing({ cookie, 'X-Expected-User-Id': userId })).status,
      404,
    )
    const badOrigin = await fetch(`${url}/identity`, {
      headers: {
        cookie: clients[0]!.cookie,
        origin: 'https://untrusted.invalid',
      },
    })
    assert.equal(badOrigin.status, 403)
    const mastra = await pools.appPool.query(
      "select count(*)::int as count from information_schema.tables where table_schema='mastra'",
    )
    assert.ok(mastra.rows[0].count > 0)
  } finally {
    await server.close()
    await pools.db.delete(user).where(
      inArray(
        user.email,
        clients.map(client => client.email),
      ),
    )
    await pools.close()
  }
})

test('独立后端启动观测容量清理', async t => {
  const pools = await prepareBackendDatabase()
  const previous = {
    OBSERVABILITY_MAX_SIZE_GB: process.env.OBSERVABILITY_MAX_SIZE_GB,
    OBSERVABILITY_CLEANUP_INTERVAL_MS:
      process.env.OBSERVABILITY_CLEANUP_INTERVAL_MS,
  }
  process.env.OBSERVABILITY_MAX_SIZE_GB = '0.000001'
  process.env.OBSERVABILITY_CLEANUP_INTERVAL_MS = '20'
  const warn = t.mock.method(console, 'warn', () => {})
  const url = 'http://127.0.0.1:4198'
  let server: Awaited<ReturnType<typeof startBackend>> | undefined
  try {
    server = await startBackend({
      pools,
      baseURL: url,
      origins: [url],
      secret: 'backend-test-secret-at-least-32-characters',
      encryptionKey: randomBytes(32).toString('base64'),
      registrationOpen: true,
    })
    await t.waitFor(
      () =>
        assert.ok(
          warn.mock.calls.some(
            call =>
              call.arguments[0] === '观测容量无法安全降至目标，已停止清理',
          ),
        ),
      { timeout: 3000 },
    )
  } finally {
    if (previous.OBSERVABILITY_MAX_SIZE_GB === undefined)
      delete process.env.OBSERVABILITY_MAX_SIZE_GB
    else
      process.env.OBSERVABILITY_MAX_SIZE_GB = previous.OBSERVABILITY_MAX_SIZE_GB
    if (previous.OBSERVABILITY_CLEANUP_INTERVAL_MS === undefined)
      delete process.env.OBSERVABILITY_CLEANUP_INTERVAL_MS
    else
      process.env.OBSERVABILITY_CLEANUP_INTERVAL_MS =
        previous.OBSERVABILITY_CLEANUP_INTERVAL_MS
    await server?.close()
    await pools.close()
  }
})

test('业务存储故障时不返回身份', async () => {
  const pools = await prepareBackendDatabase()
  const url = 'http://127.0.0.1:4198'
  const server = await startBackend({
    pools,
    baseURL: url,
    origins: [url],
    secret: 'backend-test-secret-at-least-32-characters',
    encryptionKey: randomBytes(32).toString('base64'),
    registrationOpen: true,
  })
  const client = await registerClient(url)
  await pools.appPool.end()
  try {
    const response = await fetch(`${url}/identity`, {
      headers: { cookie: client.cookie },
    })
    assert.equal(response.status, 503)
    assert.equal(
      (await fetch(`${url}/settings`, { headers: { cookie: client.cookie } }))
        .status,
      503,
    )
    assert.equal(
      (
        await fetch(`${url}/auth/sign-out`, {
          method: 'POST',
          headers: { cookie: client.cookie, origin: url },
        })
      ).status,
      503,
    )
  } finally {
    await server.close()
    const cleanup = await prepareBackendDatabase()
    await cleanup.db.delete(user).where(inArray(user.email, [client.email]))
    await cleanup.close()
  }
})
