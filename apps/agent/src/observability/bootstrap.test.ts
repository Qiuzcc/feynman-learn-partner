import { it, expect, vi } from 'vitest'
import { bootService } from './bootstrap'
import { noopTelemetry } from './telemetry'
const on = {
  DEPLOYMENT_MODE: 'dev',
  TELEMETRY_ENABLED: 'true',
  BACKEND_APM_ENABLED: 'true',
  ARMS_APP_NAME: 'example',
  ARMS_REGION_ID: 'cn-hangzhou',
  ARMS_LICENSE_KEY: 'fixture',
  ARMS_WORKSPACE: 'demo',
}
it('off skips loading and failed probe never retries business', async () => {
  const init = vi.fn(async () => {
    throw Error('loader')
  })
  const app = vi.fn(async () => {})
  await bootService({}, app, init)
  expect(init).not.toHaveBeenCalled()
  app.mockClear()
  await bootService(on, app, init)
  expect(app).toHaveBeenCalledExactlyOnceWith(noopTelemetry)
})
it('starts before backend and bounds shutdown even when backend fails', async () => {
  vi.useFakeTimers()
  try {
    const order: string[] = []
    const promise = bootService(
      on,
      async () => {
        order.push('app')
        throw Error('app failed')
      },
      async () => {
        order.push('init')
        return {
          ...noopTelemetry,
          shutdown: () => {
            order.push('stop')
            return new Promise<void>(() => {})
          },
        }
      },
    )
    const rejected = expect(promise).rejects.toThrow('app failed')
    await vi.advanceTimersByTimeAsync(2000)
    await rejected
    expect(order).toEqual(['init', 'app', 'stop'])
  } finally {
    vi.useRealTimers()
  }
})
