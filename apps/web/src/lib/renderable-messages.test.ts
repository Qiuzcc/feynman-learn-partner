import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'

import { renderableMessages } from './renderable-messages'

describe('renderableMessages', () => {
  it('converts a persisted error part into visible text', () => {
    const [message] = renderableMessages([
      {
        id: 'message-error',
        role: 'assistant',
        parts: [
          {
            type: 'error',
            error: { name: 'Error', message: 'Model unavailable' },
          },
        ],
      } as unknown as UIMessage,
    ])

    expect(message?.parts).toEqual([
      { type: 'text', text: 'Error: Model unavailable' },
    ])
  })

  it('returns messages without error parts untouched', () => {
    const messages: UIMessage[] = [
      { id: 'message-a', role: 'user', parts: [{ type: 'text', text: 'Hi' }] },
    ]

    const rendered = renderableMessages(messages)

    expect(rendered[0]).toBe(messages[0])
  })
})
