import { describe, expect, it } from 'vitest'

import {
  aggregateMessageTurns,
  getMessageRailMaxBars,
  projectMessageTurns,
  shouldShowMessageMinimap,
  summarizeMessageParts,
  type MessageRailTurn,
} from './message-rail'

describe('projectMessageTurns', () => {
  it('groups consecutive assistant messages under their user message', () => {
    expect(
      projectMessageTurns([
        { id: 'u1', role: 'user' },
        { id: 'a1', role: 'assistant' },
        { id: 'a2', role: 'assistant' },
        { id: 'u2', role: 'user' },
        { id: 'a3', role: 'assistant' },
      ]),
    ).toEqual([
      { id: 'u1', messageIndex: 0, messageIds: ['u1', 'a1', 'a2'] },
      { id: 'u2', messageIndex: 3, messageIds: ['u2', 'a3'] },
    ])
  })

  it('keeps a leading assistant message as its own turn', () => {
    expect(
      projectMessageTurns([
        { id: 'a1', role: 'assistant' },
        { id: 'u1', role: 'user' },
      ]),
    ).toEqual([
      { id: 'a1', messageIndex: 0, messageIds: ['a1'] },
      { id: 'u1', messageIndex: 1, messageIds: ['u1'] },
    ])
  })
})

describe('aggregateMessageTurns', () => {
  it('caps long conversations and keeps the first message index of each bucket', () => {
    const turns: MessageRailTurn[] = Array.from(
      { length: 120 },
      (_, index) => ({
        id: `u${index}`,
        messageIndex: index * 2,
        messageIds: [`u${index}`, `a${index}`],
      }),
    )

    const bars = aggregateMessageTurns(turns, 48)

    expect(bars.length).toBeLessThanOrEqual(48)
    expect(bars[0]).toMatchObject({
      turnIndex: 0,
      messageIndex: 0,
      turnCount: 3,
    })
    expect(bars.at(-1)?.messageIndex).toBe(234)
  })
})

describe('getMessageRailMaxBars', () => {
  it('derives the bar cap from the available rail height', () => {
    expect(getMessageRailMaxBars(379)).toBe(48)
    expect(getMessageRailMaxBars(100)).toBe(13)
  })
})

describe('shouldShowMessageMinimap', () => {
  it('requires at least two conversation turns and real overflow', () => {
    expect(shouldShowMessageMinimap(1, 2000, 600)).toBe(false)
    expect(shouldShowMessageMinimap(2, 600, 600)).toBe(false)
    expect(shouldShowMessageMinimap(2, 601, 600)).toBe(true)
  })
})

describe('summarizeMessageParts', () => {
  it('joins text parts, normalizes whitespace, and truncates by code point', () => {
    expect(
      summarizeMessageParts(
        [
          { type: 'text', text: '  第一行\n\n第二行  ' },
          { type: 'tool-call' },
          { type: 'text', text: '第三行' },
        ],
        72,
      ),
    ).toBe('第一行 第二行 第三行')

    expect(summarizeMessageParts([{ type: 'text', text: '😀😀😀' }], 2)).toBe(
      '😀😀',
    )
  })
})
