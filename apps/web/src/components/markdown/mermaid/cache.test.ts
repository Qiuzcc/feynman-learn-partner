import { it, expect } from 'vitest'
import { createMemoryCache, memoryKey, persistentKey } from './cache'
it('isolates themes and preserves whitespace', async () => {
  const light = { source: '图A\r\n  B', theme: 'light' } as const
  expect(memoryKey(light)).not.toBe(memoryKey({ ...light, theme: 'dark' }))
  expect(memoryKey(light)).toBe(memoryKey({ ...light, source: '图A\n  B' }))
  expect(memoryKey(light)).not.toBe(memoryKey({ ...light, source: '图A\nB' }))
  const key = await persistentKey(light)
  expect(key).toBeTruthy()
  expect(key).not.toContain(light.source)
})
it('counts bytes, touches entries and trims to 80%', () => {
  const c = createMemoryCache(20)
  const d = { svg: '中文', width: 1, height: 1 }
  c.set('a', d)
  c.set('b', d)
  c.set('b', d)
  expect(c.get('a')).toEqual(d)
  c.set('c', d)
  expect(c.get('b')).toBeUndefined()
  c.set('d', { ...d, svg: '字'.repeat(20) })
  expect(c.get('a')).toEqual(d)
  c.clear()
  expect(c.get('a')).toBeUndefined()
})
