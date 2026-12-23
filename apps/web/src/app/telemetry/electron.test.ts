import { expect, it, vi } from 'vitest'
import { electronOptions, readDesktop } from './electron'
import { MASTRA_URL } from '@/lib/config'
const config = {
  enabled: true,
  endpoint:
    'https://test.log.aliyuncs.com/rum/web/v2?workspace=w&service_id=x@y',
  deploymentMode: 'dev',
  release: 'desktop-1234567890abcdef',
  sessionPercent: 100,
  tracePercent: 10,
  origin: MASTRA_URL,
} as const
it('uses ratios for desktop and fails closed after disable', () => {
  const token = new AbortController(),
    options = electronOptions(config, token.signal)
  expect(options.sessionConfig.sampleRate).toBe(1)
  expect(options.tracing).toMatchObject({ sample: 10 })
  token.abort()
  expect(
    options.beforeReport({ events: [{ event_type: 'view', type: 'pv' }] }),
  ).toBeNull()
})
it('subscribes before reading and rejects late config or wrong origin', async () => {
  const token = new AbortController(),
    disabled = vi.fn(() => token.abort()),
    release = vi.fn()
  const read = vi.fn(async () => {
    disabled()
    return config
  })
  const bridge = { read, onDisabled: vi.fn(() => release) }
  expect(await readDesktop(token.signal, disabled, bridge)).toEqual({
    enabled: false,
  })
  expect(bridge.onDisabled.mock.invocationCallOrder[0]).toBeLessThan(
    read.mock.invocationCallOrder[0],
  )
  expect(release).toHaveBeenCalledOnce()
  expect(
    await readDesktop(new AbortController().signal, disabled, {
      ...bridge,
      read: async () => ({ ...config, origin: 'https://evil.invalid' }),
    }),
  ).toEqual({ enabled: false })
})
it('sends a sanitized error through the native bridge only', async () => {
  const send = vi.fn()
  window.ArmsEventBridge = { send }
  const token = new AbortController(),
    original = window.fetch
  try {
    const { loadElectron } = await import('./electron')
    const adapter = await loadElectron(config, token.signal)
    adapter.reportError({ stage: 'script', code: 'client_error' })
    await vi.waitFor(() =>
      expect(JSON.stringify(send.mock.calls)).toContain('script.client_error'),
    )
    token.abort()
    expect(window.fetch).toBe(original)
  } finally {
    token.abort()
    delete window.ArmsEventBridge
  }
})
