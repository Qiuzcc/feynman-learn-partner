import { describe, expect, it } from 'vitest'

import { computePrependScrollTop } from './virtual-message-list'

describe('computePrependScrollTop', () => {
  it('keeps the reading position when older messages are prepended', () => {
    expect(
      computePrependScrollTop(
        { firstId: 'm1', count: 2, scrollHeight: 800, scrollTop: 300 },
        { firstId: 'm0', count: 4, scrollHeight: 1200 },
      ),
    ).toBe(700)
  })

  it('does nothing when the first message did not change', () => {
    expect(
      computePrependScrollTop(
        { firstId: 'm1', count: 2, scrollHeight: 800, scrollTop: 300 },
        { firstId: 'm1', count: 3, scrollHeight: 900 },
      ),
    ).toBeNull()
  })

  it('does nothing when messages were only removed', () => {
    expect(
      computePrependScrollTop(
        { firstId: 'm1', count: 3, scrollHeight: 900, scrollTop: 300 },
        { firstId: 'm1', count: 2, scrollHeight: 800 },
      ),
    ).toBeNull()
  })
})
