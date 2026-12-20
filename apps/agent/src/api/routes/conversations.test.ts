import { page } from '../../schemas/conversations'
import { describe, expect, it, vi } from 'vitest'
import { historyMessages } from './conversations'

describe('context usage on history reload', () => {
  const createdAt = new Date('2026-12-10T10:00:00Z')
  const steps = [{ usage: { inputTokens: 5000, outputTokens: 100 } }]
  const reply = {
    id: 'a',
    role: 'assistant' as const,
    createdAt,
    content: {
      format: 2 as const,
      parts: [{ type: 'text' as const, text: 'Hi' }],
      metadata: { steps },
    },
  }

  it('retains the last measurement when only earlier messages were compacted', async () => {
    const messages = await historyMessages([reply], async () => ({
      lastObservedAt: new Date(createdAt.getTime() - 1),
    }))
    expect(messages[0]?.metadata).toMatchObject({ steps })
  })

  it.each([{ lastObservedAt: createdAt }, { observedMessageIds: ['a'] }])(
    'invalidates the last measurement after compaction (%o)',
    async record => {
      const messages = await historyMessages([reply], async () => record)
      expect(messages[0]?.metadata).not.toHaveProperty('steps')
      expect(reply.content.metadata.steps).toEqual(steps)
    },
  )

  it('does not read the observation record for legacy messages', async () => {
    const read = vi.fn()
    await historyMessages(
      [{ ...reply, content: { ...reply.content, metadata: {} } }],
      read,
    )
    expect(read).not.toHaveBeenCalled()
  })
})

it('历史页保留动态工具与元数据，拒绝无类型的消息部分', () => {
  const part = {
    type: 'tool-explain',
    input: { subject: 'math' },
    state: 'input-available',
  }
  const message = {
    id: 'm',
    role: 'assistant',
    metadata: { extra: true },
    parts: [part],
  }
  const value = { messages: [message], hasMore: false, nextCursor: null }
  expect(page.parse(value)).toEqual(value)
  expect(
    page.safeParse({ ...value, messages: [{ ...message, parts: [{}] }] })
      .success,
  ).toBe(false)
})
