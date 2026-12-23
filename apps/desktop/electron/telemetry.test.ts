import { EventEmitter } from 'node:events'
import { channel } from 'node:diagnostics_channel'
import { it, expect, vi } from 'vitest'
import { trusted, startDesktopTelemetry } from './telemetry'
const origin = 'https://test.invalid'
const config = {
  enabled: true,
  origin,
  release: 'desktop-1234567890abcdef',
  endpoint:
    'https://test.log.aliyuncs.com/rum/web/v2?workspace=w&service_id=x@y',
  deploymentMode: 'cloud',
  sessionPercent: 100,
  tracePercent: 10,
} as const
it('only registered top-level entry frames', () => {
  const url = 'app://mastra-shell/index.html#/chat/x'
  expect(trusted(url)).toBe(true)
  for (const path of [
    'https://test.invalid',
    url.replace('shell', 'shell.evil'),
    url.replace('index.html', 'test.html'),
    'app://mastra-shell/index.html?url=x',
    'chrome-extension://a',
  ])
    expect(trusted(path)).toBe(false)
})
it('checks origin and consent before loading and stops on revoke', async () => {
  const destroy = vi.fn(),
    init = vi.fn(async () => {}),
    load = vi.fn(() => ({ init, destroy })),
    notify = vi.fn()
  const deps = {
    config,
    origin,
    partition: 'persist:test',
    allowed: true,
    load,
    notify,
  }
  for (const patch of [{ origin: 'https://other.invalid' }, { allowed: false }])
    expect(startDesktopTelemetry({ ...deps, ...patch }).read()).toEqual({
      enabled: false,
    })
  expect(load).not.toHaveBeenCalled()
  const controller = startDesktopTelemetry(deps)
  expect(init).toHaveBeenCalledWith(
    expect.objectContaining({
      autoInject: false,
      collectors: expect.objectContaining({ pv: false }),
      partition: 'persist:test',
      sessionConfig: { sampleRate: 1 },
    }),
  )
  await vi.waitFor(() => expect(controller.read()).toEqual(config))
  controller.disable()
  controller.dispose()
  expect(controller.read()).toEqual({ enabled: false })
  expect(destroy).toHaveBeenCalledOnce()
})
import type { IpcMain } from 'electron'
import { fence } from './telemetry'
it('rejects stale frames and custom reports on the native SDK IPC', () => {
  const native = vi.fn(),
    bus = new EventEmitter()
  bus.on('arms:rum-bridge', native)
  bus.on('arms:rum-custom-report', native)
  const sender = {}
  const release = fence(bus as IpcMain, e => e === sender, origin)
  const secret = 'PRIVATE_TEST_SENTINEL'
  const payload = JSON.stringify([
    { event_type: 'exception', message: 'script.client_error', cause: secret },
  ])
  bus.emit('arms:rum-bridge', {}, payload)
  bus.emit('arms:rum-custom-report', sender, payload)
  bus.emit('arms:rum-bridge', sender, payload)
  release()
  bus.emit('arms:rum-bridge', sender, payload)
  expect(native).toHaveBeenCalledOnce()
  expect(JSON.stringify(native.mock.calls)).not.toContain(secret)
})

it('logs projected RUM events and matching upload results only while active in dev', async () => {
  const log = vi.spyOn(console, 'info').mockImplementation(() => {})
  const init = vi.fn(async (_options: object) => {})
  const deps = {
    config: { ...config, deploymentMode: 'dev' as const },
    origin,
    partition: 'persist:test',
    allowed: true,
    debug: true,
    load: () => ({ init, destroy: vi.fn() }),
    notify: vi.fn(),
  }
  startDesktopTelemetry({ ...deps, allowed: false, config }).dispose()
  expect(log).not.toHaveBeenCalled()
  startDesktopTelemetry({ ...deps, allowed: false }).dispose()
  expect(init).not.toHaveBeenCalled()
  expect(JSON.stringify(log.mock.calls)).toContain('consent')
  const controller = startDesktopTelemetry(deps)
  await vi.waitFor(() => expect(controller.read()).toEqual(deps.config))
  const options = init.mock.calls[0]![0] as {
    beforeReport(raw: unknown): unknown
  }
  options.beforeReport({
    events: [
      {
        event_type: 'exception',
        message: 'script.client_error',
        cause: 'SECRET',
      },
    ],
  })
  options.beforeReport({
    events: [
      {
        event_type: 'resource',
        method: 'POST',
        url: origin + '/chat/personalAssistant',
      },
    ],
  })
  const url = new URL(config.endpoint)
  function upload(statusCode: number, path = url.pathname + url.search) {
    const request = { origin: url.origin, path, method: 'POST' }
    channel('undici:request:create').publish({ request })
    if (statusCode)
      channel('undici:request:headers').publish({
        request,
        response: { statusCode },
      })
    else
      channel('undici:request:error').publish({
        request,
        error: Error('SECRET'),
      })
  }
  upload(418, '/other')
  upload(204)
  upload(403)
  upload(0)
  controller.disable()
  upload(418)
  const output = JSON.stringify(log.mock.calls)
  expect(output).toContain('[RUM]')
  expect(output).toContain('exception')
  expect(output).toContain('chat.stream')
  expect(output).toContain('204')
  expect(output).toContain('403')
  expect(output).toContain('network_error')
  expect(output).not.toMatch(/SECRET|418|aliyuncs|service_id/)
})
