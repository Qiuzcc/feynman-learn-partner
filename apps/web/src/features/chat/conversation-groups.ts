import type { ConversationDTO } from '@feynman-learn-partner/contracts'

export type ConversationGroupKey = 'today' | 'yesterday' | 'earlier'

export type ConversationGroup = {
  key: ConversationGroupKey
  label: string
  items: ConversationDTO[]
}

export const CONVERSATION_GROUP_ORDER: readonly ConversationGroupKey[] = [
  'today',
  'yesterday',
  'earlier',
]

export const CONVERSATION_GROUP_LABELS: Record<ConversationGroupKey, string> = {
  today: '今天',
  yesterday: '昨天',
  earlier: '更早',
}

/**
 * 按「今天 / 昨天 / 更早」给会话分组。
 *
 * 边界是本地时区的零点：`now` 只作为参数传入，不读 `Date.now()`，测试可注入固定时钟。
 * 输入顺序（后端已按 `updatedAt DESC` 返回）在组内保持不变，空分组不返回。
 */
export function groupConversations(
  conversations: ConversationDTO[],
  now: Date,
): ConversationGroup[] {
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const yesterdayStart = new Date(todayStart)
  yesterdayStart.setDate(yesterdayStart.getDate() - 1)

  const buckets = new Map<ConversationGroupKey, ConversationDTO[]>()
  for (const conversation of conversations) {
    const updatedAt = new Date(conversation.updatedAt)
    const key: ConversationGroupKey =
      updatedAt >= todayStart
        ? 'today'
        : updatedAt >= yesterdayStart
          ? 'yesterday'
          : 'earlier'

    const items = buckets.get(key)
    if (items) items.push(conversation)
    else buckets.set(key, [conversation])
  }

  return CONVERSATION_GROUP_ORDER.flatMap(key => {
    const items = buckets.get(key)
    return items ? [{ key, label: CONVERSATION_GROUP_LABELS[key], items }] : []
  })
}
