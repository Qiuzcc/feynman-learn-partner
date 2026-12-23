import { fileURLToPath } from 'node:url'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { register } from 'node:module'
import { gunzipSync, inflateSync } from 'node:zlib'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

const host = '127.0.0.1'
async function listen(server) {
  server.listen(0, host)
  await once(server, 'listening')
  return 'http://' + host + ':' + server.address().port
}
function unpack(body) {
  try {
    return gunzipSync(body)
  } catch {
    try {
      return inflateSync(body)
    } catch {
      return body
    }
  }
}
// Only this process loads the SDK. Do not load HTTP, Hono or providers first.
async function worker() {
  const { collectorEndpoint, rootPercent, enabled, source } = JSON.parse(
    process.argv[2],
  )
  let telemetry
  if (enabled) {
    register(
      import.meta.resolve('@loongsuite/cms_node_sdk/import-hooks'),
      import.meta.url,
    )
    const { createArmsTelemetry } = source
      ? await import('../../src/observability/arms.ts')
      : await import('../../dist/apm.mjs')
    telemetry = await createArmsTelemetry(
      {
        mode: 'dev',
        rootPercent,
        licenseKey: '1@fixture',
        serviceName: 'test',
        workspace: 'test',
        regionId: 'cn-hangzhou',
        networkStrategy: 'public',
        collectorEndpoint,
        metricFlushIntervalMs: 400,
      },
      message => console.info(message),
    )
  }
  const http = await import('node:http')
  const server = http.createServer((req, res) => {
    global.gc()
    res.end('ok')
  })
  process.on('message', async cmd => {
    if (cmd === 'close') {
      server.close()
      await telemetry?.shutdown()
      process.disconnect()
    }
  })
  process.send(await listen(server))
}
if (process.send && process.argv[1] === fileURLToPath(import.meta.url))
  await worker()

export async function withApmFixture(
  { rootPercent = 100, enabled = true, source = false } = {},
  exercise,
) {
  const http = await import('node:http')
  const reports = { metrics: [], traces: [], metadata: [] }
  const logs = []
  const collector = http.createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const kind = req.url.startsWith('/apm/trace/')
      ? 'traces'
      : req.url.startsWith('/apm/metric/')
        ? 'metrics'
        : 'metadata'
    reports[kind].push(unpack(Buffer.concat(chunks)))
    res.end('{}')
  })
  const collectorEndpoint = await listen(collector)
  const child = fork(
    new URL(import.meta.url),
    [JSON.stringify({ collectorEndpoint, rootPercent, enabled, source })],
    {
      env: {},
      execArgv: ['--expose-gc', ...(source ? ['--import', 'tsx'] : [])],
      cwd: new URL('../../', import.meta.url),
      silent: true,
    },
  )
  child.stdout.on('data', data => logs.push(data.toString()))
  child.stderr.on('data', data => logs.push(data.toString()))
  const exit = once(child, 'exit')
  const timer = setTimeout(() => child.kill('SIGKILL'), 20000)
  try {
    const [origin] = await Promise.race([
      once(child, 'message'),
      exit.then(() => {
        throw Error('fixture failed: ' + logs.join(''))
      }),
    ])
    const waitFor = async predicate => {
      for (let i = 0; i < 100; i++) {
        if (predicate(reports)) return
        await delay(50)
      }
      throw Error('missing SDK batch')
    }
    await exercise({ origin, reports, waitFor })
    child.send('close')
    const [code] = await exit
    assert.equal(code, 0, logs.join(''))
    return { ...reports, logs: logs.join('') }
  } finally {
    clearTimeout(timer)
    if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL')
    collector.close()
    collector.closeAllConnections()
  }
}
