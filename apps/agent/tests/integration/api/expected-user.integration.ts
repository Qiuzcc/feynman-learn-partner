import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { inArray } from 'drizzle-orm'
import { user } from '../../../src/db/schema'
import { prepareBackendDatabase, registerClient } from '../../helpers/backend'
import { startBackend } from '../../../src/api/server'

test('共享会话换户后，旧窗口不能读写新账户或退出其会话', async () => {
  const pools = await prepareBackendDatabase()
  const url = 'http://127.0.0.1:4198'
  const server = await startBackend({
    pools,
    baseURL: url,
    origins: [url],
    registrationOpen: true,
    secret: 'backend-test-secret-at-least-32-characters',
    encryptionKey: randomBytes(32).toString('base64'),
    webSearchTester: async () => {},
    runtimeFetch: async () => {
      throw new Error('Unexpected runtime request')
    },
  })
  const a = await registerClient(url)
  const b = await registerClient(url)
  try {
    const idA = (await a.response.json()).user.id
    const idB = (await b.response.json()).user.id
    assert.notEqual(idA, idB)
    const request = (
      path: string,
      expected?: string,
      body?: unknown,
      cookie = b.cookie,
    ) =>
      fetch(url + path, {
        method:
          path === '/settings/web-search'
            ? 'PUT'
            : body === undefined
              ? 'GET'
              : 'POST',
        headers: {
          cookie,
          origin: url,
          'content-type': 'application/json',
          'if-match': '"0"',
          ...(expected ? { 'X-Expected-User-Id': expected } : {}),
        },
        body: JSON.stringify(body),
      })
    const snapshot = async () => {
      const session = await request('/auth/get-session')
      const settings = await request('/settings', idB)
      assert.equal(settings.status, 200)
      const profile = (await session.json()).user
      assert.equal(profile.id, idB)
      return { profile, settings: await settings.json() }
    }
    const beforeB = await snapshot()
    const operations: [string, unknown?][] = [
      ['/settings'],
      ['/settings/web-search', { apiKey: 'synthetic-search' }],
      ['/conversations'],
      ['/knowledge-docs'],
      ['/knowledge-workflow/runs'],
      ['/chat/assistant', {}],
      ['/context/usage'],
      ['/suggestions/welcome', {}],
      ['/auth/update-user', { name: 'stale' }],
      [
        '/auth/change-password',
        {
          currentPassword: 'test-password-only',
          newPassword: 'new-test-password',
        },
      ],
      ['/auth/sign-out', {}],
    ]
    for (const [path, body] of operations) {
      for (const expected of [idA, undefined]) {
        const stale = await request(path, expected, body)
        assert.equal(stale.status, 409, path)
        assert.equal((await stale.json()).error, 'identity_changed')
      }
      assert.equal((await request(path, undefined, body, '')).status, 401, path)
    }
    const afterB = await snapshot()
    assert.deepEqual(afterB, beforeB)
    const preflight = await fetch(`${url}/settings/web-search`, {
      method: 'OPTIONS',
      headers: {
        origin: url,
        'access-control-request-method': 'PUT',
        'access-control-request-headers': 'X-Expected-User-Id, If-Match',
      },
    })
    assert.equal(preflight.status, 204)
    const allowed = preflight.headers
      .get('access-control-allow-headers')
      ?.toLowerCase()
      .split(/,\s*/)
    for (const header of ['x-expected-user-id', 'if-match'])
      assert.ok(allowed?.includes(header))
    assert.equal(
      (await request('/auth/update-user', idB, { name: 'updated' })).status,
      200,
    )
    assert.equal((await snapshot()).profile.name, 'updated')
    assert.equal(
      (
        await request('/auth/change-password', idB, {
          currentPassword: 'test-password-only',
          newPassword: 'new-test-password',
        })
      ).status,
      200,
    )
  } finally {
    await server.close()
    await pools.db.delete(user).where(inArray(user.email, [a.email, b.email]))
    await pools.close()
  }
})
