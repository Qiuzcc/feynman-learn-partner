import { describe, expect, it } from 'vitest'

import { isLatestMessageOfRole } from './message-actions'

const messages = [
  { role: 'user' },
  { role: 'assistant' },
  { role: 'user' },
  { role: 'assistant' },
]

describe('isLatestMessageOfRole', () => {
  it('finds the latest user and assistant messages', () => {
    expect(isLatestMessageOfRole(messages, 0, 'user')).toBe(false)
    expect(isLatestMessageOfRole(messages, 2, 'user')).toBe(true)
    expect(isLatestMessageOfRole(messages, 1, 'assistant')).toBe(false)
    expect(isLatestMessageOfRole(messages, 3, 'assistant')).toBe(true)
  })

  it('rejects empty input and out-of-range indexes', () => {
    expect(isLatestMessageOfRole([], 0, 'user')).toBe(false)
    expect(isLatestMessageOfRole(messages, -1, 'user')).toBe(false)
    expect(isLatestMessageOfRole(messages, messages.length, 'user')).toBe(false)
  })

  it('rejects a message whose role does not match', () => {
    expect(isLatestMessageOfRole(messages, 2, 'assistant')).toBe(false)
  })
})
