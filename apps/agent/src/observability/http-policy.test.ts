import { expect, it } from 'vitest'
import { networkPolicy } from './http-policy'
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
