import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  getOrCreateResourceId,
  getSelectedThreadId,
  setSelectedThreadId,
} from './identity'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('resource identity', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('creates one UUID resource ID and keeps it across reads', () => {
    const first = getOrCreateResourceId(window.localStorage)
    const second = getOrCreateResourceId(window.localStorage)

    expect(first).toMatch(UUID_PATTERN)
    expect(second).toBe(first)
    expect(window.localStorage.getItem('mastra-demo.resource-id')).toBe(first)
  })

  it('replaces an invalid stored value instead of reusing it', () => {
    window.localStorage.setItem('mastra-demo.resource-id', 'not-a-uuid')

    const resourceId = getOrCreateResourceId(window.localStorage)

    expect(resourceId).toMatch(UUID_PATTERN)
    expect(window.localStorage.getItem('mastra-demo.resource-id')).toBe(
      resourceId,
    )
  })

  it('keeps one in-memory resource ID when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage unavailable')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage unavailable')
    })

    const first = getOrCreateResourceId()
    const second = getOrCreateResourceId()

    expect(first).toMatch(UUID_PATTERN)
    expect(second).toBe(first)
  })
})

describe('selected conversation identity', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('stores and reads only the selected thread ID', () => {
    setSelectedThreadId('thread-a', window.localStorage)

    expect(getSelectedThreadId(window.localStorage)).toBe('thread-a')
    expect(window.localStorage.getItem('mastra-demo.selected-thread-id')).toBe(
      'thread-a',
    )
  })

  it('clears the selected thread ID', () => {
    setSelectedThreadId('thread-a', window.localStorage)
    setSelectedThreadId(null, window.localStorage)

    expect(getSelectedThreadId(window.localStorage)).toBeNull()
    expect(
      window.localStorage.getItem('mastra-demo.selected-thread-id'),
    ).toBeNull()
  })

  it('does not throw when selected thread storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage unavailable')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage unavailable')
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('storage unavailable')
    })

    expect(() => getSelectedThreadId()).not.toThrow()
    expect(() => setSelectedThreadId('thread-a')).not.toThrow()
    expect(() => setSelectedThreadId(null)).not.toThrow()
  })
})
