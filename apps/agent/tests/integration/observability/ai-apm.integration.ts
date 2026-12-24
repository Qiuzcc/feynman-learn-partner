import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test, { mock } from 'node:test'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import type { ApmConfig } from '../../../src/config/apm'
import type { Telemetry } from '../../../src/observability/telemetry'

// ESM interception is process-wide. Import all Mastra modules after starting APM.
async function exercise(local: string) {
  const { createIsolatedStorage } =
    await import('../../helpers/isolated-storage')
  const { createTestMastra, buildService } =
    await import('../../helpers/observability')
  const db = createIsolatedStorage()
  const store = db.createStore()
  try {
    if (local === 'down') {
      assert.ok(store.stores.observability)
      mock.method(store.stores.observability, 'init', async () => {
        throw Error('offline')
      })
    }
    if (local === 'off') {
      delete store.stores.observability
      await store.init()
    }
    const { mastra, observability } =
      local === 'off'
        ? buildService(store, undefined)
        : await createTestMastra(store)
    try {
      const agent = mastra.getAgent('pgValidation')
      const model = await agent.getModel()
      const generate = mock.method(model, 'doGenerate')
      agent.__updateModel({ model })
      const response = await agent.generate(
        'local-context Bearer PRIVATE_TEST_SENTINEL_CREDENTIAL',
      )
      assert.equal(response.text, 'pong')
      assert.equal(generate.mock.callCount(), 1)
      await observability?.flush()
    } finally {
      await observability?.shutdown()
      await mastra.shutdown()
    }
    const table = db.schema + '.mastra_span_events'
    const { rows } = await db.observabilityPool.query(
      'SELECT to_regclass($1) AS relation',
      [table],
    )
    if (local !== 'on') assert.equal(rows[0].relation, null)
    else {
      assert.ok(rows[0].relation)
      const data = await db.observabilityPool.query(
        'SELECT * FROM "' + db.schema + '".mastra_span_events',
      )
      assert.match(JSON.stringify(data.rows), /local-context/)
      assert.doesNotMatch(JSON.stringify(data.rows), /PRIVATE_TEST_SENTINEL/)
    }
  } finally {
    await store.close()
    await db.close()
  }
}

async function run(cloud: boolean, local: string) {
  const traces: Buffer[] = []
  const sink = createServer(async (req, res) => {
    const parts: Buffer[] = []
    for await (const chunk of req) parts.push(chunk)
    const body = Buffer.concat(parts)
    if (req.url?.startsWith('/apm/trace/'))
      traces.push(
        req.headers['content-encoding'] === 'gzip' ? gunzipSync(body) : body,
      )
    res.end('{}')
  })
  sink.listen(0, '127.0.0.1')
  await once(sink, 'listening')
  const address = sink.address()
  assert.ok(address && typeof address === 'object')
  let telemetry: Telemetry | undefined
  try {
    const config: ApmConfig & { collectorEndpoint: string } = {
      mode: 'dev',
      rootPercent: 100,
      licenseKey: '1@fixture',
      serviceName: 'pg-fixture',
      workspace: 'fixture',
      regionId: 'cn-hangzhou',
      networkStrategy: 'public',
      collectorEndpoint: 'http://127.0.0.1:' + address.port,
    }
    if (cloud) {
      const { createArmsTelemetry } =
        await import('../../../src/observability/arms')
      telemetry = await createArmsTelemetry(config)
    }
    await exercise(local)
  } finally {
    await telemetry?.shutdown()
    sink.close()
    sink.closeAllConnections()
  }
  const data = Buffer.concat(traces)
  assert.equal(data.includes('pg-mock'), cloud, 'model trace in cloud')
  assert.equal(data.includes('PRIVATE_TEST_SENTINEL'), false)
  assert.equal(data.includes('local-context'), false)
}

if (process.argv[2] === '--worker') {
  await run(process.argv[3] === 'on', process.argv[4]!)
} else {
  for (const [cloud, local] of [
    ['on', 'on'],
    ['on', 'off'],
    ['off', 'on'],
    ['off', 'off'],
    ['on', 'down'],
  ] as const) {
    test('AI APM ' + cloud + ' with Studio ' + local, () => {
      execFileSync(
        process.execPath,
        [
          '--import',
          'tsx',
          fileURLToPath(import.meta.url),
          '--worker',
          cloud,
          local,
        ],
        { env: {}, timeout: 30000 },
      )
    })
  }
}
