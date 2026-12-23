import { EventEmitter } from 'node:events'
import { channel } from 'node:diagnostics_channel'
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

it('observes only dev APM uploads through shutdown without exposing credentials', async () => {
  const log = vi.spyOn(console, 'info').mockImplementation(() => {})
  const env = { ...on, TELEMETRY_DEBUG: 'true' }
  const upload = (
    status?: number,
    host = 'test.cn-hangzhou.log.aliyuncs.com',
  ) => {
    const request = Object.assign(new EventEmitter(), {
      method: 'POST',
      host,
      path: '/apm/trace/api/v1/arms/otel/SECRET/id',
    })
    channel('http.client.request.start').publish({ request })
    if (status) request.emit('response', { statusCode: status })
    request.emit('close')
  }
  const init = async () => ({
    ...noopTelemetry,
    async shutdown() {
      upload(429)
    },
  })
  for (const settings of [
    on,
    { ...env, DEPLOYMENT_MODE: 'cloud' },
    { ...env, DEPLOYMENT_MODE: 'selfhost' },
  ])
    await bootService(settings, async () => {}, init)
  expect(log).not.toHaveBeenCalled()
  await bootService(
    env,
    async () => {
      upload(418, 'unrelated.invalid')
      upload(204)
      upload()
    },
    init,
  )
  upload(418)
  const output = JSON.stringify(log.mock.calls)
  expect(output).toContain('[APM]')
  expect(output).toContain('204')
  expect(output).toContain('429')
  expect(output).toContain('network_error')
  expect(output).not.toMatch(/SECRET|418|aliyuncs/)
})
