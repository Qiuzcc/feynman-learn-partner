import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { inArray } from 'drizzle-orm'
import { user } from '../../src/db/schema'
import { databaseEnv } from './postgres'
import { prepareBackendDatabase, registerClient } from './backend'

export async function probeEntry(mode: 'source' | 'built' | 'bootstrap') {
  const listener = createServer().listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const address = listener.address()
  assert.ok(address && typeof address !== 'string')
  const url = 'http://127.0.0.1:' + address.port
  await new Promise<void>(resolve => listener.close(() => resolve()))
  const args =
    mode === 'bootstrap'
      ? ['dist/bootstrap.mjs']
      : mode === 'built'
        ? ['dist/backend.mjs']
        : ['--import', 'tsx', 'src/main.ts']
  const env = {
    ...databaseEnv,
    BACKEND_BASE_URL: url,
    BACKEND_ORIGINS: url,
    BACKEND_SECRET: randomBytes(32).toString('hex'),
    BACKEND_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  }
  const pools = await prepareBackendDatabase()
  const suffix = randomUUID()
  const other = suffix + '@test.invalid'
  async function run(
    overrides: Record<string, string>,
    check?: () => Promise<void>,
  ) {
    const child = spawn(process.execPath, args, {
      env: { ...env, ...overrides },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    for (const pipe of [child.stdout, child.stderr])
      pipe.on('data', data => {
        output += data
      })
    const done = once(child, 'close')
    const timer = setTimeout(() => child.kill('SIGKILL'), 20000)
    try {
      if (check) {
        while (child.exitCode === null && !child.signalCode) {
          const response = await fetch(url + '/auth/get-session', {
            signal: AbortSignal.timeout(1500),
          }).catch(() => null)
          if (response) {
            assert.equal(response.status, 200)
            for (const path of ['/docs', '/docs/scalar.js', '/openapi.json'])
              assert.equal((await fetch(url + path)).status, 404)
            assert.equal(await response.json(), null)
            const status = await fetch(url + '/auth/registration-status')
            assert.equal(status.status, 200)
            assert.deepEqual(await status.json(), {
              open: overrides.BACKEND_REGISTRATION_OPEN !== 'false',
            })
            await check()
            return
          }
          await delay(100)
        }
        assert.fail('Backend exited before readiness')
      }
      const [code] = await done
      assert.equal(code, 1)
      assert.ok(output.includes(Object.keys(overrides)[0]!))
    } finally {
      if (child.exitCode === null && !child.signalCode) child.kill('SIGTERM')
      const [code] = await done
      clearTimeout(timer)
      for (const value of [
        env.BACKEND_SECRET,
        env.BACKEND_ENCRYPTION_KEY,
        env.DATABASE_URL,
        'invalid-secret-marker',
      ]) {
        assert.ok(!output.includes(value))
      }
      if (check) assert.equal(code, 0)
    }
  }
  try {
    if (mode === 'source') {
      for (const [key, value] of [
        ['BACKEND_ENCRYPTION_KEY', 'invalid-secret-marker'],
        ['BACKEND_BASE_URL', 'http://127.0.0.1'],
        ['BACKEND_BASE_URL', 'http://127.0.0.1:0'],
        ['BACKEND_REGISTRATION_OPEN', 'yes'],
        ['BACKEND_LISTEN_HOST', 'invalid-secret-marker'],
        ['BACKEND_ORIGINS', ','],
        ['DATABASE_URL', ''],
        ['OBSERVABILITY_DATABASE_URL', ''],
        ['BACKEND_SECRET', ''],
      ] as const)
        await run({ [key]: value })
    }
    const headers = { origin: url, 'content-type': 'application/json' }
    let account!: Awaited<ReturnType<typeof registerClient>>
    await run({}, async () => {
      assert.equal(
        (
          await fetch(url + '/auth/get-session', {
            headers: { origin: 'https://untrusted.invalid' },
          })
        ).status,
        403,
      )
      account = await registerClient(url, suffix)
    })
    await run({ BACKEND_REGISTRATION_OPEN: 'false' }, async () => {
      const denied = await fetch(url + '/auth/sign-up/email', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          email: other,
          name: suffix,
          password: account.password,
        }),
      })
      assert.ok(denied.status >= 400 && denied.status < 500)
      assert.equal(
        (await denied.json()).code,
        'EMAIL_PASSWORD_SIGN_UP_DISABLED',
      )
      const res = await fetch(url + '/auth/sign-in/email', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          email: account.email,
          password: account.password,
        }),
      })
      assert.equal(res.status, 200)
      const cookie = res.headers
        .getSetCookie()
        .map(c => c.split(';')[0])
        .join('; ')
      assert.equal(
        (
          await fetch(url + '/settings', {
            headers: { cookie, 'X-Expected-User-Id': account.userId },
          })
        ).status,
        200,
      )
    })
    await assert.rejects(fetch(url + '/auth/get-session'))
  } finally {
    try {
      await pools.db
        .delete(user)
        .where(
          inArray(user.email, ['backend-' + suffix + '@test.invalid', other]),
        )
    } finally {
      await pools.close()
    }
  }
}
