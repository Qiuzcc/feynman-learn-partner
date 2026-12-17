import {
  CONVERSATION_TITLE_PREVIEW_LENGTH,
  getConversationTitlePreview,
} from '@feynman-learn-partner/contracts'
import { describe, expect, it } from 'vitest'

describe('conversation title preview', () => {
  it('normalizes whitespace before truncating', () => {
    expect(getConversationTitlePreview('  hello\n   world  ')).toBe(
      'hello world',
    )
  })

  it('returns an empty preview for blank text', () => {
    expect(getConversationTitlePreview('   ')).toBe('')
  })

  it('truncates by Unicode code point', () => {
    const preview = getConversationTitlePreview('😀'.repeat(35))

    expect(Array.from(preview)).toHaveLength(CONVERSATION_TITLE_PREVIEW_LENGTH)
  })
})
