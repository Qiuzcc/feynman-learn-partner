import { describe, expect, it } from 'vitest'

import type { ConversationDTO } from '@feynman-learn-partner/contracts'
import { groupConversations } from './conversation-groups'

// 2026-12-10 10:00 本地时间；测试数据一律用本地时间构造，避免受机器时区影响。
const NOW = new Date(2026, 11, 10, 10, 0, 0)

function conversation(id: string, updatedAt: Date): ConversationDTO {
  return {
    id,
    resourceId: 'resource-a',
    title: id,
    titleKind: 'generated',
    contextUsageLimit: 128_000,
    modelConfig: null,
    createdAt: updatedAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  }
}

describe('groupConversations', () => {
  it('groups by local day and keeps input order', () => {
    const groups = groupConversations(
      [
        conversation('today-9', new Date(2026, 11, 10, 9, 0, 0)),
        conversation('yesterday-23', new Date(2026, 11, 9, 23, 0, 0)),
        conversation('yesterday-0030', new Date(2026, 11, 9, 0, 30, 0)),
        conversation('three-days-ago', new Date(2026, 11, 7, 12, 0, 0)),
      ],
      NOW,
    )

    expect(groups.map(group => group.key)).toEqual([
      'today',
      'yesterday',
      'earlier',
    ])
    expect(groups.map(group => group.label)).toEqual(['今天', '昨天', '更早'])
    expect(groups[0]?.items.map(item => item.id)).toEqual(['today-9'])
    expect(groups[1]?.items.map(item => item.id)).toEqual([
      'yesterday-23',
      'yesterday-0030',
    ])
    expect(groups[2]?.items.map(item => item.id)).toEqual(['three-days-ago'])
  })

  it('treats local midnight as the start of today', () => {
    const groups = groupConversations(
      [
        conversation('midnight', new Date(2026, 11, 10, 0, 0, 0, 0)),
        conversation('just-before', new Date(2026, 11, 9, 23, 59, 59, 999)),
      ],
      NOW,
    )

    expect(groups[0]?.key).toBe('today')
    expect(groups[0]?.items.map(item => item.id)).toEqual(['midnight'])
    expect(groups[1]?.key).toBe('yesterday')
    expect(groups[1]?.items.map(item => item.id)).toEqual(['just-before'])
  })

  it('omits empty groups', () => {
    const groups = groupConversations(
      [
        conversation('today', new Date(2026, 11, 10, 8, 0, 0)),
        conversation('old', new Date(2026, 10, 1, 8, 0, 0)),
      ],
      NOW,
    )

    expect(groups.map(group => group.key)).toEqual(['today', 'earlier'])
  })

  it('returns an empty list for no conversations', () => {
    expect(groupConversations([], NOW)).toEqual([])
  })
})
