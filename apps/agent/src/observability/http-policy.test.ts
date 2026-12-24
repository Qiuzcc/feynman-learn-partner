import { expect, it } from 'vitest'
import { NodeSDK } from '@loongsuite/cms_node_sdk'
import { networkPolicy, protectNetworkMetrics } from './http-policy'
const { http, undici } = networkPolicy().instrumentations!
it('accepts ordinary traffic but skips probes, upgrades and unsafe or internal paths', () => {
  for (const url of ['/new/api', '/auth/login', '/conversations/123/messages'])
    expect(http.ignoreIncomingRequestHook({ url, method: 'GET' })).toBe(false)
  for (const url of [
    '/readyz?x=1',
    '/reset-password/SECRET',
    '/%74oken/SECRET',
    '/signed/SECRET',
    '/%zz',
    'http://user:SECRET@host/a',
  ])
    expect(http.ignoreIncomingRequestHook({ url })).toBe(true)
  expect(
    http.ignoreIncomingRequestHook({ method: 'OPTIONS', url: '/chat' }),
  ).toBe(true)
  for (const path of [
    '/apm/trace/api/v1/arms/otel/SECRET/id',
    '/apm/metric/health/check',
    '/agentconfig',
  ]) {
    expect(
      http.ignoreOutgoingRequestHook({
        hostname: 'example.log.aliyuncs.com',
        path,
      }),
    ).toBe(true)
    expect(
      undici.ignoreRequestHook({
        origin: 'https://example.log.aliyuncs.com',
        method: 'POST',
        headers: ['authorization', 'test'],
        path,
      }),
    ).toBe(true)
  }
  expect(
    undici.ignoreRequestHook({
      origin: 'https://dashscope.aliyuncs.com',
      path: '/v1/chat/completions',
    }),
  ).toBe(false)
  expect(
    http.ignoreOutgoingRequestHook({
      hostname: 'example.com',
      path: '/agentconfig',
    }),
  ).toBe(false)
})
it('does not mutate requests or include query values in span attributes', () => {
  const path = '/search?Api%4bey=SECRET&X-Signature=SECRET'
  const headers = Object.freeze({ authorization: 'Bearer SECRET' })
  const r = Object.freeze({
    path,
    url: path,
    origin: 'https://search.test',
    headers,
    body: 'SECRET',
  })
  for (const fn of [
    http.startIncomingSpanHook,
    http.startOutgoingSpanHook,
    undici.startSpanHook,
  ]) {
    const attrs = fn(r)
    expect(attrs['url.path']).toBe('/search')
    expect(attrs['url.query']).toBe('')
    expect(JSON.stringify(attrs)).not.toContain('SECRET')
  }
  expect(r.path).toBe(path)
})

it.each(['key/SECRET', 'access-key/SECRET', 'relay/SECRET', '%6bey/SECRET'])(
  'hides arbitrary model prefixes (%s) without changing the request',
  prefix => {
    const req = Object.freeze({
      method: 'POST',
      path: '/gateway/' + prefix + '/v1/chat/completions?x=SECRET',
    })
    for (const [start, hook] of [
      [http.startOutgoingSpanHook, http.requestHook],
      [undici.startSpanHook, undici.requestHook],
    ]) {
      const attrs = start(req)
      expect(attrs['url.path']).toBe('/v1/chat/completions')
      expect(JSON.stringify(attrs)).not.toContain('SECRET')
      let name = ''
      hook(
        {
          updateName(value: string) {
            name = value
          },
        },
        req,
      )
      expect(name).toBe('POST /v1/chat/completions')
    }
  },
)

it('ignores WebSocket upgrades regardless of header case', () => {
  for (const key of ['Upgrade', 'upgrade', 'UPGRADE']) {
    const req = { path: '/speech', headers: { [key]: 'websocket' } }
    expect(http.ignoreOutgoingRequestHook(req)).toBe(true)
    expect(http.ignoreIncomingRequestHook(req)).toBe(true)
  }
})

it('sets numeric client status without copying the reason phrase', () => {
  const attrs = {}
  http.responseHook(
    {
      setAttributes(values: object) {
        Object.assign(attrs, values)
      },
    },
    { headers: {}, statusCode: 401, statusMessage: 'SECRET' },
  )
  expect(attrs).toEqual({
    'http.response.status_code': 401,
    'http.status_code': 401,
  })
})

it('protects authenticated Fetch POSTs when a custom base query or fragment hides the API suffix', () => {
  const request = {
    origin: 'https://model.test',
    method: 'POST',
    headers: ['Authorization', 'Bearer SECRET'],
  }
  for (const path of [
    '/relay/SECRET/v1?api-version=test/chat/completions',
    '/relay/SECRET/v1',
  ]) {
    expect(undici.startSpanHook({ ...request, path })['url.path']).toBe(
      '/:custom',
    )
  }
  for (const path of [
    '/v1/tools/search',
    '/search_api/web_search',
    '/api/v1/mcp/servers/WebSearch/tools/call',
  ]) {
    expect(undici.startSpanHook({ ...request, path })['url.path']).toBe(path)
  }
  expect(
    undici.startSpanHook({ ...request, headers: [], path: '/public' })[
      'url.path'
    ],
  ).toBe('/public')
})

it('aggregates requests with different untrusted parent labels into one series', async () => {
  // Use the real SDK meter without starting timers, plugins or ARMS exports.
  const sdk = new NodeSDK({
    exportMode: 'rum',
    autoDetectResources: false,
    remoteConfig: { mode: 'local' },
    instrumentations: { http: { enabled: true } },
  })
  try {
    protectNetworkMetrics(sdk)
    const meter = sdk.getMeter('http')
    const count = meter.createCounter('requests')
    const duration = meter.createHistogram('duration', { boundaries: [5] })
    for (const id of ['a', 'b']) {
      const labels = Object.freeze({
        endpoint: '/chat',
        prpc: '/path?key=' + id,
        ppid: id,
      })
      count.add(1, labels)
      duration.record(2, labels)
    }
    const records = await meter.collectAndReset()
    for (const [name, value] of [
      ['requests', 2],
      ['duration_count', 2],
      ['duration_sum', 4],
    ] as const) {
      const group = records.filter(r => r.name === name)
      expect(group).toHaveLength(1)
      expect(group[0]?.value).toBe(value)
      expect(group[0]?.attributes).toEqual({ endpoint: '/chat' })
    }
  } finally {
    await sdk.shutdown()
  }
})
