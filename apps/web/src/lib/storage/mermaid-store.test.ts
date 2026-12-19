import { it, expect, vi, afterEach } from 'vitest'
import { openMermaidStore } from './mermaid-store'
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
it('degrades when storage is unavailable', async () => {
  vi.stubGlobal('indexedDB', undefined)
  const store = openMermaidStore('a', new AbortController().signal)
  await store.write('a', { svg: 'x', width: 1, height: 1 })
  expect(await store.read('a')).toBeNull()
})
it('bounds blocked opens and closes late connections', async () => {
  vi.useFakeTimers()
  const request = { result: { close: vi.fn() }, onsuccess: () => {} }
  vi.stubGlobal('indexedDB', { open: () => request })
  const store = openMermaidStore('a', new AbortController().signal)
  const result = store.read('a')
  await vi.advanceTimersByTimeAsync(2000)
  expect(await result).toBeNull()
  request.onsuccess()
  expect(request.result.close).toHaveBeenCalled()
})
