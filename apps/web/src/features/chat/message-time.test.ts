import { describe, expect, it } from 'vitest'

import { formatMessageTime } from './message-time'

describe('formatMessageTime', () => {
  const now = new Date(2026, 11, 14, 12, 0, 0)

  it('shows only the local time for a message created today', () => {
    expect(
      formatMessageTime(new Date(2026, 11, 14, 9, 5, 0).toISOString(), now),
    ).toBe('09:05')
  })

  it('includes the month and day for an earlier message', () => {
    expect(
      formatMessageTime(new Date(2026, 11, 13, 23, 7, 0).toISOString(), now),
    ).toBe('12-13 23:07')
  })

  it.each([undefined, null, '', 'not-a-date'])(
    'returns null for missing or invalid creation time %s',
    value => {
      expect(formatMessageTime(value, now)).toBeNull()
    },
  )
})
