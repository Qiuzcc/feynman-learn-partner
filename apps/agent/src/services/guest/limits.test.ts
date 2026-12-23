import { it, expect, vi } from 'vitest'
import { checkRate, acquireSlot } from './limits'
it('分区限频、过期与幂等释放', () => {
  vi.useFakeTimers()
  try {
    checkRate('a', 1, 100)
    checkRate('b', 1, 100)
    expect(() => checkRate('a', 1, 100)).toThrow('rate_limited')
    vi.advanceTimersByTime(100)
    checkRate('a', 1, 100)
    const release = acquireSlot('a', 1)
    expect(() => acquireSlot('a', 1)).toThrow()
    release()
    const next = acquireSlot('a', 1)
    release()
    expect(() => acquireSlot('a', 1)).toThrow()
    next()
  } finally {
    vi.useRealTimers()
  }
})
