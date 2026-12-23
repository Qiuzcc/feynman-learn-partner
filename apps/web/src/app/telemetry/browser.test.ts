import { expect, it } from 'vitest'
import { browserOptions, guardFetch } from './browser'
import { vi } from 'vitest'
import { workspaceFetch } from '@/lib/http/workspace-fetch'
import { testScope } from '@/test/scope'
const config = {
  enabled: true,
  endpoint:
    'https://test.log.aliyuncs.com/rum/web/v2?workspace=w&service_id=x@y',
  deploymentMode: 'dev',
  sessionPercent: 100,
  tracePercent: 10,
  release: 'web-1234567890abcdef',
} as const
it('projects wire context, percent sampling, synchronous closure', () => {
  const token = new AbortController()
  const options = browserOptions(config, token.signal)
  expect(options.sessionConfig.sampling).toBe(100)
  expect(options.tracing).toMatchObject({
    sample: 10,
    baggage: false,
    tracestate: false,
  })
  expect(
    browserOptions({ ...config, tracePercent: 0 }, token.signal).tracing,
  ).toBe(false)
  const bundle = {
    user: { name: 'PRIVATE_TEST_SENTINEL' },
    events: [{ event_type: 'exception', message: 'react.client_error' }],
  }
  const wire = options.beforeReport(bundle)
  expect(wire).toBeTruthy()
  expect(JSON.stringify(wire)).not.toContain('PRIVATE_TEST_SENTINEL')
  token.abort()
  expect(options.beforeReport(bundle)).toBeNull()
})
it('even SDK same origin fallback cannot intercept auth, redirects or stale references', async () => {
  const original = vi.fn(),
    sdk = vi.fn(),
    scope = new AbortController()
  const fetch = guardFetch(original, sdk, scope.signal, 'https://test.invalid')
  const valid = 'https://test.invalid/chat/personalAssistant'
  await fetch('https://test.invalid/api/auth', { redirect: 'error' })
  await fetch(valid)
  await fetch(valid, { redirect: 'error' })
  scope.abort()
  await fetch(valid, { redirect: 'error' })
  expect(sdk).toHaveBeenCalledOnce()
  expect(original).toHaveBeenCalledTimes(3)
})
it('runs pinned SDK with a fake network and restores fetch on revocation', async () => {
  const calls: RequestInit[] = []
  const original = vi.fn(async (_: unknown, init?: RequestInit) => {
    if (init) calls.push(init)
    return new Response('{}')
  })
  vi.stubGlobal('fetch', original)
  const controller = new AbortController()
  try {
    // The chat transport may be created before the user opts in.
    const send = workspaceFetch({ ...testScope, origin: location.origin })
    const { loadBrowser } = await import('./browser')
    const adapter = await loadBrowser(
      { ...config, tracePercent: 100 },
      controller.signal,
    )
    await window.fetch(location.origin + '/api/auth', { redirect: 'error' })
    await send('/chat/personalAssistant', { method: 'POST' })
    expect(new Headers(calls[0].headers).has('traceparent')).toBe(false)
    const headers = new Headers(calls[1].headers)
    expect(headers.get('X-Expected-User-Id')).toBe(testScope.userId)
    expect(headers.has('baggage')).toBe(false)
    expect(headers.has('tracestate')).toBe(false)
    expect(headers.get('traceparent')).toMatch(/^00-/)
    adapter.reportError({ stage: 'react', code: 'client_error' })
    await vi.waitFor(
      () =>
        expect(
          calls.some(call => String(call.body).includes('react.client_error')),
        ).toBe(true),
      { timeout: 2200 },
    )
    controller.abort()
    expect(window.fetch).toBe(original)
    const before = calls.length
    await send('/chat/personalAssistant', { method: 'POST' })
    expect(new Headers(calls[before].headers).has('traceparent')).toBe(false)
  } finally {
    controller.abort()
    vi.unstubAllGlobals()
  }
})
