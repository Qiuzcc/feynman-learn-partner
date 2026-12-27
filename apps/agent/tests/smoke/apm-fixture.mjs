import { fileURLToPath } from 'node:url'
import { fork } from 'node:child_process'
import { once } from 'node:events'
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
  const {
    collectorEndpoint,
    rootPercent,
    enabled,
    source,
    upstream,
    aiOrigin,
    failHook,
  } = JSON.parse(process.argv[2])
  let telemetry
  if (failHook) {
    // Only this child gets a broken AI loader. Leave tsx's own hooks intact.
    const { default: modules, syncBuiltinESMExports } =
      await import('node:module')
    const original = modules.register
    modules.register = (name, ...args) => {
      if (name === '@loongsuite/cms_node_sdk/import-hooks')
        throw Error('PRIVATE_TEST_SENTINEL')
      return original(name, ...args)
    }
    syncBuiltinESMExports()
  }
  if (enabled) {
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
        spanProcessors: [
          {
            setContextManager() {},
            onStart() {},
            async forceFlush() {},
            async shutdown() {},
            onEnd(span) {
              process.send({
                kind: span.kind,
                duration: span.duration,
                name: span.name,
                attributes: span.attributes,
                events: span.events,
                links: span.links,
                status: span.status,
                scope: span.instrumentationScope?.name,
                ...span.spanContext(),
                parent: span.parentSpanContext?.spanId,
              })
            },
          },
        ],
      },
      message => console.info(message),
    )
  }
  const { Hono } = await import('hono')
  const { serve } = await import('@hono/node-server')
  const { tsImport } = await import('tsx/esm/api')
  const { httpTelemetry } = await tsImport(
    '../../src/api/http-telemetry.ts',
    import.meta.url,
  )
  const app = new Hono()
  if (telemetry) app.use('*', httpTelemetry(telemetry))
  app.get('/speech-probe', async c => {
    if (!telemetry) return c.text('disabled')
    const close = telemetry.openedStream()
    const op = telemetry.startRetelling({
      operationId: 'synthetic-probe',
      actor: 'member',
    })
    op.phase('prepare')(true)
    const client = op.recognize(
      'bailian',
      'wss://PRIVATE-TEST.cn-beijing.maas.aliyuncs.com/api-ws/v1/inference',
    )
    client.mark('recognition')
    op.event('ready')
    op.event('first_audio')
    op.event('done')
    client.finish({ outcome: 'succeeded' })
    op.phase('seal')(true)
    op.client({
      permissionBefore: 'unknown',
      permissionAfter: 'denied',
      sentBytes: 96000,
      sentFrames: 30,
      captureMs: 3000,
      receivedPartial: 0,
      receivedFinal: 0,
      rendered: false,
      private: 'PRIVATE_TEST_SENTINEL',
    })
    op.summary({
      quality: 'silent_audio',
      ready: true,
      readyMs: 8,
      forwardedBytes: 96000,
      audioMs: 3000,
      finalizeMs: 12,
      lowEnergyRatio: 1,
      private: 'PRIVATE_TEST_SENTINEL',
    })
    op.stream.mark('seal')
    op.stream.finish({ outcome: 'succeeded' })
    close('normal')
    return c.text('ok')
  })
  app.get('/logging', async c => {
    await delay(1)
    for (const method of ['log', 'info', 'warn', 'error'])
      console[method]('fixture-log-' + method)
    return c.text('ok')
  })
  const closeAi = aiOrigin
    ? await (
        await import('./apm-ai-worker.mjs')
      ).mountAiRoutes(app, aiOrigin, source)
    : undefined
  if (upstream) {
    const { exerciseClients } = await import('./apm-upstream.mjs')
    app.get('/outbound', async c => {
      const op = telemetry?.beginOperation('chat.stream', {})
      await exerciseClients(upstream)
      op?.finish({ outcome: 'succeeded' })
      return c.text('ok')
    })
  }
  app.get('/', c => {
    global.gc()
    return c.text('ok')
  })
  app.post('/chat/personalAssistant', c => c.text('PRIVATE_TEST_SENTINEL', 500))
  app.get('/conversations/:id/messages', c => c.text('ok'))
  app.get(
    '/slow',
    () =>
      new Response(
        new ReadableStream({
          async start(controller) {
            controller.enqueue(new TextEncoder().encode('first'))
            await delay(620)
            if (controller.desiredSize !== null) controller.close()
          },
        }),
      ),
  )
  const server = serve({ fetch: app.fetch, hostname: host, port: 0 })
  await once(server, 'listening')
  console.info('fixture-outside-request')
  process.on('message', async cmd => {
    if (cmd === 'close') {
      server.close()
      await closeAi?.()
      await telemetry?.shutdown()
      process.disconnect()
    }
  })
  process.send('http://' + host + ':' + server.address().port)
}
if (process.send && process.argv[1] === fileURLToPath(import.meta.url))
  await worker()

export async function withApmFixture(
  {
    rootPercent = 100,
    enabled = true,
    source = false,
    upstream,
    aiOrigin,
    failHook,
  } = {},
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
    [
      JSON.stringify({
        collectorEndpoint,
        rootPercent,
        enabled,
        source,
        upstream,
        aiOrigin,
        failHook,
      }),
    ],
    {
      env: {},
      execArgv: ['--expose-gc', ...(source ? ['--import', 'tsx'] : [])],
      cwd: new URL('../../', import.meta.url),
      silent: true,
    },
  )
  child.stdout.on('data', data => logs.push(data.toString()))
  child.stderr.on('data', data => logs.push(data.toString()))
  const spans = []
  child.on('message', span => {
    if (typeof span === 'object') spans.push(span)
  })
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
    return { ...reports, spans, logs: logs.join('') }
  } finally {
    clearTimeout(timer)
    if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL')
    collector.close()
    collector.closeAllConnections()
  }
}
