import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createIdlePreloader } from './idle-preload'

const callbacks = new Map<number, IdleRequestCallback>()
const mark = vi.fn()
let id = 0
function runIdle(budget = 10) {
  const [key, run] = [...callbacks][0]!
  callbacks.delete(key)
  run({ didTimeout: false, timeRemaining: () => budget })
}
beforeEach(() => {
  mark.mockClear()
  vi.stubGlobal('performance', { mark, now: () => Date.now() })
  vi.stubGlobal('requestIdleCallback', (run: IdleRequestCallback) => {
    callbacks.set(++id, run)
    return id
  })
  vi.stubGlobal('cancelIdleCallback', (key: number) => callbacks.delete(key))
})
afterEach(() => {
  callbacks.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('waits for all jobs in a batch, including rejected jobs, then yields', async () => {
  const a = Promise.withResolvers<void>(),
    b = Promise.withResolvers<void>()
  const third = vi.fn(async () => {})
  const queue = createIdlePreloader(
    [() => a.promise, () => b.promise, third],
    new AbortController().signal,
  )
  expect(callbacks.size).toBe(0)
  queue.setEnabled(true)
  queue.setEnabled(true)
  expect(callbacks.size).toBe(1)
  runIdle(0)
  expect(mark).not.toHaveBeenCalled()
  runIdle()
  a.reject(Error('offline'))
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(callbacks.size).toBe(0)
  queue.setEnabled(false)
  b.resolve()
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(callbacks.size).toBe(0)
  queue.setEnabled(true)
  expect(callbacks.size).toBe(1)
  expect(third).not.toHaveBeenCalled()
  runIdle()
  await vi.waitFor(() =>
    expect(mark.mock.calls).toEqual([['web-idle-start'], ['web-idle-end']]),
  )
  expect(third).toHaveBeenCalledOnce()
  expect(callbacks.size).toBe(0)
})
it('cancels stale callbacks and resumes once when all constraints clear', async () => {
  const connection = Object.assign(new EventTarget(), { saveData: true })
  vi.stubGlobal('navigator', { connection, onLine: true })
  const visibility = vi
    .spyOn(document, 'visibilityState', 'get')
    .mockReturnValue('visible')
  const load = vi.fn(async () => {})
  const queue = createIdlePreloader([load], new AbortController().signal)
  queue.setEnabled(true)
  expect(callbacks.size).toBe(0)
  connection.saveData = false
  connection.dispatchEvent(new Event('change'))
  const stale = [...callbacks.values()][0]!
  visibility.mockReturnValue('hidden')
  document.dispatchEvent(new Event('visibilitychange'))
  expect(callbacks.size).toBe(0)
  Object.assign(navigator, { onLine: false })
  visibility.mockReturnValue('visible')
  document.dispatchEvent(new Event('visibilitychange'))
  expect(callbacks.size).toBe(0)
  Object.assign(navigator, { onLine: true })
  window.dispatchEvent(new Event('online'))
  window.dispatchEvent(new Event('online'))
  expect(callbacks.size).toBe(1)
  stale({ didTimeout: false, timeRemaining: () => 30 })
  await Promise.resolve()
  expect(load).not.toHaveBeenCalled()
  runIdle()
  await vi.waitFor(() => expect(load).toHaveBeenCalledOnce())
})
it('ignores empty and aborted queues and drops late completions', async () => {
  const load = vi.fn(async () => {})
  const controller = new AbortController()
  createIdlePreloader([], controller.signal).setEnabled(true)
  createIdlePreloader([load], AbortSignal.abort()).setEnabled(true)
  expect(callbacks.size).toBe(0)
  const pending = Promise.withResolvers<void>()
  const queue = createIdlePreloader(
    [
      () => pending.promise,
      () => {
        throw Error()
      },
      load,
    ],
    controller.signal,
  )
  queue.setEnabled(true)
  runIdle()
  await Promise.resolve()
  controller.abort()
  queue.dispose()
  pending.resolve()
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(callbacks.size).toBe(0)
  expect(mark.mock.calls).toEqual([['web-idle-start']])
  expect(load).not.toHaveBeenCalled()
})
it('falls back to cancellable timers with no idle or connection API', async () => {
  vi.unstubAllGlobals()
  vi.useFakeTimers()
  vi.stubGlobal('requestIdleCallback', undefined)
  const load = vi.fn(async () => {})
  const queue = createIdlePreloader(
    [
      () => {
        throw Error()
      },
      load,
      load,
    ],
    new AbortController().signal,
  )
  queue.setEnabled(true)
  await vi.advanceTimersByTimeAsync(199)
  expect(load).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(load).toHaveBeenCalledOnce()
  queue.dispose()
  expect(vi.getTimerCount()).toBe(0)
})
