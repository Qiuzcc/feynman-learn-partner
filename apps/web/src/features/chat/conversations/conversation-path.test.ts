import { expect, it } from 'vitest'
import { decodePathname, parseChatThreadId } from './conversation-path'

it('preserves a malformed escape and decodes a chat path only once', () => {
  expect(decodePathname('/chat/a%')).toBe('/chat/a%')
  expect(decodePathname('/chat/a%2520b')).toBe('/chat/a%20b')
  expect(parseChatThreadId(decodePathname('/chat/a%2520b'))).toBe('a%20b')
  expect(parseChatThreadId('/settings/account')).toBeNull()
})
