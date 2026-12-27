import { it, expect, vi } from 'vitest'
import { createRuntime } from './runtime'
const cfg = {
  enabled: true,
  endpoint:
    'https://test.log.aliyuncs.com/rum/web/v2?workspace=w&service_id=x@y',
  release: 'web-1234567890abcdef',
  deploymentMode: 'dev',
}
const error = { stage: 'react', code: 'client_error' } as const
const mock = () => ({ stop: vi.fn(), reportError: vi.fn() })
it('starts automatically once, no replay, closes permanently', async () => {
  const adapter = mock(),
    load = vi.fn(async () => adapter),
    readWeb = vi.fn(async () => cfg)
  const r = createRuntime({ desktop: false, load, readWeb })
  r.client.reportError(error)
  await Promise.all([r.start(), r.start()])
  expect(readWeb).toHaveBeenCalledTimes(1)
  expect(load).toHaveBeenCalledTimes(1)
  expect(adapter.reportError).not.toHaveBeenCalled()
  r.client.reportError(error)
  r.dispose()
  r.dispose()
  await r.start()
  r.client.reportError(error)
  expect(adapter.stop).toHaveBeenCalledTimes(1)
  expect(adapter.reportError).toHaveBeenCalledTimes(1)
})
it('desktop never falls back, untrusted config stays off', async () => {
  const readWeb = vi.fn(async () => '<html>'),
    load = vi.fn(async () => mock())
  for (const desktop of [true, false]) {
    const r = createRuntime({ desktop, load, readWeb })
    await r.start()
  }
  expect(readWeb).toHaveBeenCalledTimes(1)
  expect(load).not.toHaveBeenCalled()
})
it('stops late adapters', async () => {
  const adapter = mock(),
    pending = Promise.withResolvers<typeof adapter>(),
    load = vi.fn(() => pending.promise)
  const r = createRuntime({ desktop: false, load, readWeb: async () => cfg })
  const starting = r.start()
  await vi.waitFor(() => expect(load).toHaveBeenCalled())
  r.dispose()
  pending.resolve(adapter)
  await starting
  expect(adapter.stop).toHaveBeenCalledOnce()
})

it('rebind retains session but abort invalidates it before effect cleanup', async () => {
  const adapter = mock(),
    load = vi.fn(async () => adapter)
  const r = createRuntime({ desktop: false, load, readWeb: async () => cfg })
  const scope = new AbortController()
  const release = r.bindScope(scope.signal)
  await r.start()
  r.bindScope(scope.signal)
  release()
  r.client.reportError(error)
  scope.abort()
  r.client.reportError(error)
  expect(adapter.reportError).toHaveBeenCalledOnce()
  expect(load).toHaveBeenCalledOnce()
  expect(adapter.stop).toHaveBeenCalledOnce()
})
it('撤销后旧录音不得上报', async () => {
  const adapter = { ...mock(), reportRecording: vi.fn() }
  const r = createRuntime({
    desktop: false,
    load: async () => adapter,
    readWeb: async () => ({ ...cfg, tracePercent: 100 }),
  })
  const s = new AbortController()
  r.bindScope(s.signal)
  await r.start()
  const rec = r.client.beginRecording?.(s.signal)
  expect(rec?.active()).toBe(true)
  s.abort()
  expect(rec?.active()).toBe(false)
  rec?.finish(
    {
      permissionBefore: 'unknown',
      permissionAfter: 'unknown',
      captureMs: 0,
      sentFrames: 0,
      sentBytes: 0,
      receivedPartial: 0,
      receivedFinal: 0,
      rendered: false,
    },
    'unknown',
  )
  expect(adapter.reportRecording).not.toHaveBeenCalled()
})
