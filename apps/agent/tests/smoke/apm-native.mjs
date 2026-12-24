import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { withApmFixture } from './apm-fixture.mjs'

async function runtime() {
  const { metrics } = await withApmFixture({}, async ({ origin }) => {
    for (let i = 0; i < 6; i++) {
      await (await fetch(origin)).text()
      await delay(220)
    }
  })
  const body = Buffer.concat(metrics)
  for (const family of [
    'arms_process.cpu.utilization',
    'arms_process.memory.usage',
    'arms_v8js.memory.heap.used',
    'arms_v8js.gc.count',
    'arms_nodejs.eventloop.delay.p99',
    'arms_nodejs.eventloop.utilization',
  ])
    assert.ok(body.includes(family), 'missing ' + family)
  assert.ok(metrics.filter(m => m.includes('arms_process.cpu')).length >= 2)
  const off = await withApmFixture({ enabled: false }, async ({ origin }) =>
    assert.equal(await (await fetch(origin)).text(), 'ok'),
  )
  assert.equal(off.metrics.length + off.metadata.length + off.traces.length, 0)
}
function verifyClean({ metrics, traces, metadata, logs, spans }) {
  for (const payload of [
    ...metrics,
    ...traces,
    ...metadata,
    logs,
    JSON.stringify(spans),
  ])
    assert.ok(
      !payload.includes('PRIVATE_TEST_SENTINEL'),
      'secret in exported telemetry',
    )
}
async function logging() {
  for (const options of [
    { enabled: false },
    { source: true },
    { source: false },
  ]) {
    const result = await withApmFixture(options, async ({ origin }) => {
      assert.equal(await (await fetch(origin + '/logging')).text(), 'ok')
    })
    const lines = result.logs.split('\n')
    assert.ok(lines.includes('fixture-outside-request'))
    let prefix = ''
    if (options.enabled !== false) {
      const server = result.spans.find(s => s.kind === 1)
      assert.ok(server?.traceId && server.spanId)
      prefix = `[trace_id=${server.traceId} span_id=${server.spanId}] `
    }
    for (const method of ['log', 'info', 'warn', 'error']) {
      const message = 'fixture-log-' + method
      assert.deepEqual(
        lines.filter(line => line.includes(message)),
        [prefix + message],
      )
    }
    for (const batch of [
      ...result.metrics,
      ...result.traces,
      ...result.metadata,
    ])
      assert.ok(
        !batch.includes('fixture-log-'),
        'console message exported by APM',
      )
  }
}
async function inbound() {
  const unsampled = await withApmFixture(
    { source: true, rootPercent: 0 },
    async ({ origin }) => {
      const response = await fetch(origin + '/chat/personalAssistant', {
        method: 'POST',
      })
      for (const id of ['first', 'second']) {
        const r = await fetch(origin + '/conversations/' + id + '/messages', {
          headers: {
            'eagleeye-prpc':
              '/conversations/' + id + '/messages?token=PRIVATE_TEST_SENTINEL',
            'eagleeye-pappname': 'PRIVATE_TEST_SENTINEL-' + id,
          },
        })
        await r.text()
      }
      assert.ok(response.headers.get('X-Request-Id'))
      await response.text()
    },
  )
  verifyClean(unsampled)
  assert.ok(
    Buffer.concat(unsampled.metrics).includes('/conversations/:id/messages'),
  )
  assert.equal(unsampled.spans.length, 0)
  assert.ok(
    Buffer.concat(unsampled.metrics).includes('arms_rpc_requests_count'),
  )
  const parent = 'b'.repeat(16)
  const traceId = 'a'.repeat(32)
  const ids = new Map()
  const dynamicRoutes = [
    '/knowledge-docs/:id/favorite',
    '/knowledge-docs/runs/:id/draft',
    '/retellings/:id/finish',
    '/settings/models/:id',
    '/conversations/:id/forks',
    '/conversations/:id/model-config',
  ]
  const result = await withApmFixture({}, async ({ origin }) => {
    const res = await fetch(
      origin + '/chat/personalAssistant?token=PRIVATE_TEST_SENTINEL',
      {
        method: 'POST',
        headers: {
          traceparent: '00-' + traceId + '-' + parent + '-01',
          cookie: 'sid=PRIVATE_TEST_SENTINEL',
          'eagleeye-prpc': '/chat?token=PRIVATE_TEST_SENTINEL',
          'eagleeye-pappname': 'PRIVATE_TEST_SENTINEL',
          'X-Request-Id': 'caller',
        },
      },
    )
    assert.equal(res.status, 500)
    await res.text()
    ids.set('POST /chat/personalAssistant', res.headers.get('X-Request-Id'))
    await Promise.all(
      ['dynamicA', 'dynamicB'].map(async id => {
        const path = '/conversations/' + id + '/messages'
        const r = await fetch(origin + path)
        ids.set('GET ' + path, r.headers.get('X-Request-Id'))
        await r.text()
      }),
    )
    for (const path of dynamicRoutes)
      await (await fetch(origin + path.replace(':id', 'dynamicC'))).text()
    await (await fetch(origin + '/readyz')).text()
    await (
      await fetch(origin + '/chat/personalAssistant', { method: 'OPTIONS' })
    ).text()
    assert.equal((await fetch(origin + '/new-route')).status, 404)
    const slow = await fetch(origin + '/slow')
    assert.equal(await slow.text(), 'first')
    await (await fetch(origin + '/slow')).body.cancel()
    await delay(60)
  })
  verifyClean(result)
  const metrics = Buffer.concat(result.metrics)
  for (const suffix of ['count', 'seconds', 'error_count', 'slow_count'])
    assert.ok(
      metrics.includes('arms_rpc_requests_' + suffix),
      'missing HTTP ' + suffix,
    )
  assert.ok(metrics.includes('/conversations/:id/messages'))
  for (const path of dynamicRoutes)
    assert.ok(metrics.includes(path), 'unmapped ' + path)
  for (const value of ['dynamicA', 'dynamicB', 'dynamicC'])
    assert.ok(!metrics.includes(value))
  const servers = result.spans.filter(s => s.kind === 1)
  assert.equal(servers.length, 6 + dynamicRoutes.length)
  assert.ok(servers.some(s => s.name === 'GET /new-route'))
  assert.equal(new Set(ids.values()).size, 3)
  for (const [name, id] of ids) {
    assert.ok(id && id !== 'caller')
    const matching = servers.filter(s => s.attributes['flp.request_id'] === id)
    assert.equal(matching.length, 1)
    assert.equal(matching[0].name, name)
    if (name.startsWith('POST')) {
      assert.equal(matching[0].traceId, traceId)
      assert.equal(matching[0].parent, parent)
    }
  }
}
async function outbound() {
  const { withUpstream } = await import('./apm-upstream.mjs')
  let baseline
  for (const [enabled, source, rootPercent = 100] of [
    [false, false],
    [true, false],
    [true, true],
    [true, true, 0],
  ])
    await withUpstream(async (upstream, attempts) => {
      const result = await withApmFixture(
        { upstream, enabled, source, rootPercent },
        async ({ origin }) => {
          const r = await fetch(origin + '/outbound', {
            headers: { baggage: 'secret=PRIVATE_TEST_SENTINEL' },
          })
          assert.equal(await r.text(), 'ok')
        },
      )
      assert.equal(
        attempts.filter(a => a.path === '/retry').length,
        2,
        result.logs,
      )
      assert.ok(
        attempts.some(a => a.path === '/abort'),
        result.logs,
      )
      assert.ok(attempts.every(a => a.authMatched && !a.baggage))
      const paths = attempts.map(a => a.path)
      if (!enabled) {
        baseline = paths
        assert.ok(attempts.every(a => !a.traceparent))
        return
      }
      assert.deepEqual(paths, baseline)
      const metrics = Buffer.concat(result.metrics)
      const upgrades = attempts.filter(a => a.path === '/speech-upgrade')
      assert.deepEqual(
        upgrades.map(a => a.traceHeaders),
        [[]],
      )
      assert.ok(!metrics.includes('/speech-upgrade'))
      verifyClean(result)
      assert.ok(metrics.includes('/v1/chat/completions'))
      if (rootPercent === 0) {
        assert.equal(result.spans.length, 0)
        return
      }
      const requests = attempts.filter(a => a.path !== '/speech-upgrade')
      const clients = result.spans.filter(s => s.kind === 2)
      assert.equal(clients.length, requests.length)
      assert.equal(
        clients.filter(s => s.name === 'POST /v1/chat/completions').length,
        2,
      )
      assert.ok(clients.some(s => s.name === 'POST /:custom'))
      assert.ok(
        clients.some(
          s => s.name === 'POST /api/v1/mcp/servers/WebSearch/tools/call',
        ),
      )
      for (const code of [200, 401]) {
        const native = clients.filter(s => s.name === 'GET /native/' + code)
        assert.equal(native.length, 2)
        for (const s of native)
          assert.equal(s.attributes['http.response.status_code'], code)
      }
      const server = result.spans.find(s => s.kind === 1)
      assert.ok(
        clients.every(
          s => s.traceId === server.traceId && s.parent === server.spanId,
        ),
      )
      for (const [name, code] of [
        ['GET /unauthorized', 401],
        ['GET /retry', 500],
      ])
        assert.ok(
          clients.some(
            s =>
              s.name === name &&
              s.attributes['http.response.status_code'] === code,
          ),
        )
      assert.deepEqual(
        requests.map(a => a.traceparent).sort(),
        clients
          .map(s => '00-' + server.traceId + '-' + s.spanId + '-01')
          .sort(),
      )
      for (const s of clients) {
        assert.ok(s.duration.some(v => v > 0))
        assert.ok(
          s.attributes['server.address'] || s.attributes['net.peer.name'],
        )
      }
      assert.equal(result.spans.filter(s => s.name === 'chat.stream').length, 1)
      assert.ok(metrics.includes('http_client'))
      assert.ok(metrics.includes('arms_rpc_requests_error_count'))
      assert.ok(metrics.includes('network'))
    })
}
async function ai() {
  const { runAi } = await import('./apm-ai.mjs')
  await runAi()
}
const scenarios = { runtime, logging, inbound, outbound, ai }
const scenario = process.argv[2]
assert.ok(scenario === 'all' || Object.hasOwn(scenarios, scenario))
for (const [name, test] of Object.entries(scenarios)) {
  if (scenario === 'all' || scenario === name) {
    await test()
    console.log(name, 'OK')
  }
}
