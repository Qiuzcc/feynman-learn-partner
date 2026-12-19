import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { startBackend } from '../../../src/api/server'
import { readBackendConfig } from '../../../src/config/env'
import {
  prepareBackendDatabase,
  startDatabaseProxy,
} from '../../helpers/backend'
import { createDatabasePools } from '../../../src/db/pools'
import { databaseEnv } from '../../helpers/postgres'
import { createServer } from 'node:net'
import { once } from 'node:events'

test('独立监听与业务就绪', async () => {
  const listener = createServer().listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const addr = listener.address()
  assert.ok(addr && typeof addr === 'object')
  listener.close()
  const origin = 'https://learn.example'
  const config = readBackendConfig({
    BACKEND_BASE_URL: origin,
    BACKEND_ORIGINS: origin,
    BACKEND_LISTEN_HOST: '127.0.0.1',
    BACKEND_LISTEN_PORT: String(addr.port),
    BACKEND_SECRET: randomBytes(32).toString('hex'),
    BACKEND_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    BACKEND_REGISTRATION_OPEN: 'false',
  })
  await (await prepareBackendDatabase()).close()
  const proxy = await startDatabaseProxy(databaseEnv.DATABASE_URL)
  const pools = createDatabasePools({ ...databaseEnv, DATABASE_URL: proxy.url })
  pools.appPool.on('error', () => {})
  const url = 'http://127.0.0.1:' + addr.port
  try {
    const server = await startBackend({ ...config, pools })
    try {
      assert.equal(server.url, origin)
      assert.equal((await fetch(url + '/auth/get-session')).status, 200)
      assert.equal((await fetch(url + '/readyz')).status, 200)
      const busy = await Promise.all(
        Array.from({ length: 10 }, () => pools.appPool.connect()),
      )
      try {
        assert.equal((await fetch(url + '/readyz')).status, 503)
        await new Promise(resolve => setTimeout(resolve, 100))
        assert.equal(pools.appPool.waitingCount, 0)
      } finally {
        busy.forEach(client => client.release())
      }
      proxy.setEnabled(false)
      const down = await fetch(url + '/readyz')
      assert.equal(down.status, 503)
      assert.equal(await down.text(), '')
      proxy.setEnabled(true)
      assert.equal((await fetch(url + '/readyz')).status, 200)
    } finally {
      await server.close()
    }
  } finally {
    await pools.close()
    await proxy.close()
  }
})
