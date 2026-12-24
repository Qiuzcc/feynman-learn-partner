import { renderHook, act } from '@testing-library/react'
import { useClientTelemetry } from '@/lib/telemetry'
import { expect, it, vi } from 'vitest'
import { TelemetryProvider } from './provider'
import { createRuntime } from './runtime'
function setup(enabled = true) {
  const adapter = { reportError: vi.fn(), stop: vi.fn() }
  const load = vi.fn(async () => adapter)
  const runtime = createRuntime({
    desktop: false,
    readWeb: async () => ({
      enabled,
      deploymentMode: 'dev',
      release: 'web-1234567890abcdef',
      endpoint:
        'https://test.log.aliyuncs.com/rum/web/v2?workspace=w&service_id=x@y',
    }),
    load,
  })
  const { result } = renderHook(useClientTelemetry, {
    wrapper: ({ children }) => (
      <TelemetryProvider runtime={runtime}>{children}</TelemetryProvider>
    ),
  })
  return { runtime, load, adapter, client: result.current }
}
it.each([null, 'false'])(
  'starts from config regardless of legacy preference %s',
  async preference => {
    const key = 'diagnostics.v1'
    if (preference === null) localStorage.removeItem(key)
    else localStorage.setItem(key, preference)
    const { runtime, load, adapter, client } = setup()
    try {
      await act(() => runtime.start())
      expect(load).toHaveBeenCalledOnce()
      expect(localStorage.getItem(key)).toBe(preference)
      act(() => {
        localStorage.removeItem(key)
        window.dispatchEvent(new StorageEvent('storage', { key }))
      })
      client.reportError({ stage: 'react', code: 'client_error' })
      expect(adapter.reportError).toHaveBeenCalledOnce()
      expect(adapter.stop).not.toHaveBeenCalled()
    } finally {
      runtime.dispose()
      localStorage.removeItem(key)
    }
  },
)
it('does not load when configuration disables RUM', async () => {
  const { runtime, load } = setup(false)
  await act(() => runtime.start())
  expect(load).not.toHaveBeenCalled()
  runtime.dispose()
})
