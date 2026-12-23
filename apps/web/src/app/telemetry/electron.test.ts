import { expect, it, vi } from 'vitest'
import { electronOptions, readDesktop } from './electron'
import { projector } from '@/lib/rum-policy'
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
    original = vi.fn(async () => new Response('{}'))
  vi.stubGlobal('fetch', original)
  try {
    const { loadElectron } = await import('./electron')
    const unsubscribe = vi.fn()
    let navigate!: (pathname: string) => void
    const adapter = await loadElectron(config, token.signal, visit => {
      navigate = visit
      visit('/')
      return unsubscribe
    })
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now())
    const pending = window.fetch(MASTRA_URL + '/retellings', {
      redirect: 'error',
      method: 'GET',
    })
    now.mockReturnValue(Date.now() + 50)
    navigate('/chat/PRIVATE_TEST_SENTINEL')
    navigate('/chat/second')
    navigate('/chat/second')
    await pending
    now.mockRestore()
    adapter.reportError({ stage: 'script', code: 'client_error' })
    await vi.waitFor(() =>
      expect(JSON.stringify(send.mock.calls)).toContain('script.client_error'),
    )
    expect(JSON.stringify(send.mock.calls)).not.toContain(
      'PRIVATE_TEST_SENTINEL',
    )
    const main = projector(config, MASTRA_URL, token.signal, 'electron')
    const readEvents = () =>
      send.mock.calls.flatMap(([payload]) => JSON.parse(payload))
    await vi.waitFor(() =>
      expect(readEvents()).toContainEqual(
        expect.objectContaining({ type: 'fetch' }),
      ),
    )
    const events = readEvents()
    const pages = events
      .filter(event => event.type === 'pv')
      .map(event => main({ events: [event] })?.view)
    expect(pages.map(page => page?.name)).toEqual([
      '/',
      '/chat/:id',
      '/chat/:id',
    ])
    expect(new Set(pages.map(page => page?.id)).size).toBe(3)
    const resource = events.find(e => e.type === 'fetch')
    expect(main({ events: [resource] })?.view).toEqual(pages[0])
    token.abort()
    expect(unsubscribe).toHaveBeenCalledOnce()
    expect(window.fetch).toBe(original)
  } finally {
    token.abort()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    delete window.ArmsEventBridge
  }
})
